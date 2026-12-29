// Cadena de modelos, ordenada por cuota diaria y latencia (no por tamaño).
// Verificada contra ai.google.dev/gemini-api/docs/deprecations el 2026-12-29:
// gemini-3.1-flash-lite se apaga el 2027-05-07; los otros dos no tienen fecha.
export const MODEL_CHAIN = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3.6-flash"];

export interface ChainResult {
  text: string;
  modelUsed: string | null;
  rateLimited: string[];
  // Un error por intento, en orden: el primero suele ser la causa real.
  errors: { model: string; message: string }[];
}

const isQuota = (msg: string) => /\b429\b|Too Many Requests|quota/i.test(msg);
const isTransient = (msg: string) => /\b50[0234]\b|overloaded|unavailable|fetch failed/i.test(msg);

// Prueba cada modelo en orden. Si alguno falló por algo pasajero (servicio
// saturado), le da una segunda vuelta solo a esos antes de rendirse.
export async function generateWithFallback(
  models: string[],
  call: (model: string) => Promise<string>,
  retryDelayMs = 800
): Promise<ChainResult> {
  const rateLimited: string[] = [];
  const errors: ChainResult["errors"] = [];
  let pending = models;

  for (let round = 0; round < 2 && pending.length > 0; round++) {
    if (round > 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    const retry: string[] = [];
    for (const model of pending) {
      try {
        const text = await call(model);
        if (text) return { text, modelUsed: model, rateLimited, errors };
        errors.push({ model, message: "Respuesta vacía" });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push({ model, message });
        if (isQuota(message)) rateLimited.push(model);
        else if (isTransient(message)) retry.push(model);
      }
    }
    pending = retry;
  }
  return { text: "", modelUsed: null, rateLimited, errors };
}
