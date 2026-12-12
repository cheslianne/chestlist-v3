/**
 * Backup AI provider used when Gemini is missing, rate-limited or failing.
 *
 * Talks to any OpenAI-compatible `/chat/completions` endpoint (OpenRouter, Groq,
 * Cerebras, Mistral, a local Ollama, ...), so switching providers is an `.env` change.
 * Models listed in FALLBACK_LLM_MODELS are tried in order until one returns valid JSON.
 *
 * Privacy rule: callers must never send raw diary text through this path.
 */

export interface FallbackLlmConfig {
  baseUrl: string;
  apiKey: string;
  models: string[];
}

export interface FallbackJsonRequest {
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface FallbackJsonResult {
  json: Record<string, unknown>;
  model: string;
}

export function isFallbackLlmConfigured(cfg: FallbackLlmConfig): boolean {
  return Boolean(cfg.baseUrl && cfg.apiKey && cfg.models.length > 0);
}

/** Pulls the first JSON object out of a reply, tolerating ```json fences or stray prose. */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const text = raw.trim();
  if (!text) return null;
  const candidates = [text];
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(text.slice(first, last + 1));

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // try the next candidate
    }
  }
  return null;
}

async function callOneModel(
  cfg: FallbackLlmConfig,
  model: string,
  req: FallbackJsonRequest,
  signal: AbortSignal
): Promise<Record<string, unknown> | null> {
  const url = `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
      // Optional attribution headers understood by OpenRouter; ignored elsewhere.
      'X-Title': 'Chestlist',
    },
    body: JSON.stringify({
      model,
      temperature: req.temperature ?? 0.3,
      max_tokens: req.maxTokens ?? 900,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: `${req.system}\nReply with a single JSON object only.` },
        { role: 'user', content: req.user },
      ],
    }),
  });
  if (!res.ok) {
    console.warn('[Chestlist][AI][fallback] Provider error:', { model, status: res.status });
    return null;
  }
  const body = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  return extractJsonObject(body.choices?.[0]?.message?.content ?? '');
}

/**
 * Tries each configured fallback model in order within one shared time budget.
 * Returns null (never throws) so callers can drop to their local fallback.
 */
export async function generateJsonWithFallbackProvider(
  cfg: FallbackLlmConfig,
  req: FallbackJsonRequest
): Promise<FallbackJsonResult | null> {
  if (!isFallbackLlmConfigured(cfg)) return null;

  const deadline = Date.now() + (req.timeoutMs ?? 8000);
  for (const model of cfg.models) {
    const remainingMs = deadline - Date.now();
    if (remainingMs < 400 || req.signal?.aborted) break;

    const timeoutSignal = AbortSignal.timeout(remainingMs);
    const signal = req.signal ? AbortSignal.any([req.signal, timeoutSignal]) : timeoutSignal;
    try {
      const json = await callOneModel(cfg, model, req, signal);
      if (json) return { json, model };
    } catch (err) {
      console.warn('[Chestlist][AI][fallback] Model call failed:', {
        model,
        reason: err instanceof Error ? err.name : 'unknown',
      });
    }
  }
  return null;
}
