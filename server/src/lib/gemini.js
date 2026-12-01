import { config } from '../config.js';

export const geminiEnabled = () => Boolean(config.geminiKey);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 429 = rate limited, 5xx = Google-side trouble (503 "high demand" is the common one). Worth retrying.
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const TOTAL_BUDGET_MS = 25_000; // never keep a shopper waiting longer than this across ALL attempts
const PER_ATTEMPT_MS = 15_000;

class GeminiHttpError extends Error {
  constructor(status, body) {
    super(`Gemini ${status}: ${body}`);
    this.status = status;
  }
}

/** One HTTP call to one model. Throws GeminiHttpError for non-2xx, or an Error for empty/invalid output. */
async function requestOnce(model, { system, prompt, json, temperature }, timeoutMs) {
  const generationConfig = { temperature };
  if (json) generationConfig.responseMimeType = 'application/json';
  // 2.5-flash "thinks" by default, which adds seconds of latency; not needed for extraction.
  if (/2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new GeminiHttpError(res.status, (await res.text()).slice(0, 300));

  const data = await res.json();
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) throw new Error('Gemini returned an empty response');
  return json ? JSON.parse(text.replace(/^```json|^```|```$/gm, '').trim()) : text;
}

/**
 * Calls Gemini with resilience:
 *  - 429/5xx/timeouts/garbled output: retry the same model once (backoff + jitter)
 *  - still failing, or 404 (model unavailable): move to the next model in GEMINI_FALLBACK_MODELS
 *  - 400/401/403: our request or key is wrong, so retrying or switching models can't help: fail at once
 *  - everything shares one time budget, so the shopper never waits more than ~25 s
 * json=true  -> asks for application/json and returns the parsed object
 * json=false -> returns plain text
 */
export async function gemini({ system, prompt, json = true, temperature = 0.2 }) {
  if (!geminiEnabled()) throw new Error('GEMINI_API_KEY is not set');

  const models = [config.geminiModel, ...config.geminiFallbackModels.filter((m) => m !== config.geminiModel)];
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  let lastErr;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadline - Date.now();
      if (remaining < 1000) throw lastErr ?? new Error('Gemini time budget exhausted');
      try {
        const out = await requestOnce(model, { system, prompt, json, temperature }, Math.min(PER_ATTEMPT_MS, remaining));
        if (i > 0) console.warn(`[gemini] answered by fallback model ${model}`);
        return out;
      } catch (err) {
        lastErr = err;
        if (err.status === 404) break; // this model is not available: no point retrying it
        if (err.status && !RETRYABLE.has(err.status)) throw err; // 400/401/403 and similar
        if (attempt === 0) await sleep(config.geminiRetryDelayMs * (1 + Math.random())); // backoff + jitter
      }
    }
    if (i < models.length - 1) {
      console.warn(`[gemini] ${model} unavailable (${lastErr.status ?? lastErr.name}), trying ${models[i + 1]}`);
    }
  }
  throw lastErr;
}