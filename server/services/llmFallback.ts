/**
 * Backup AI provider used when Gemini is missing, rate-limited or failing.
 *
 * Talks to any OpenAI-compatible `/chat/completions` endpoint (OpenRouter, Groq,
 * Cerebras, Mistral, a local Ollama, ...), so switching providers is an `.env` change.
 * Models listed in FALLBACK_LLM_MODELS are tried in order until one returns valid JSON.
 *
 * The same client also talks to Groq, the main AI for diary features (see config `groqLlm`).
 *
 * Privacy rule: raw diary text may only go to Groq (Zero Data Retention, no training).
 * Callers must never send raw diary text to the generic backup provider.
 */

export interface FallbackLlmConfig {
  baseUrl: string;
  apiKey: string;
  models: string[];
  /** Short name used in logs, e.g. 'groq' or 'fallback'. */
  label?: string;
}

export interface FallbackJsonRequest {
  system: string;
  user: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Optional image as a data URL (vision models only, e.g. Groq qwen/qwen3.8-27b). */
  imageDataUrl?: string;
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

/** gpt-oss models think before answering; other models reject the reasoning_effort field. */
export function isReasoningModel(model: string): boolean {
  return model.startsWith('openai/gpt-oss');
}

/** Qwen models on Groq think out loud unless told to hide it, which would break the JSON. */
function hidesReasoning(model: string): boolean {
  return model.startsWith('qwen/');
}

export function buildChatBody(model: string, req: FallbackJsonRequest): Record<string, unknown> {
  const reasoning = isReasoningModel(model);
  return {
    model,
    temperature: req.temperature ?? 0.3,
    // Thinking tokens count toward the limit, so reasoning models get extra room.
    max_tokens: (req.maxTokens ?? 900) + (reasoning ? 1500 : 0),
    ...(reasoning ? { reasoning_effort: 'low' } : {}),
    ...(hidesReasoning(model) ? { reasoning_format: 'hidden' } : {}),
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: `${req.system}\nReply with a single JSON object only.` },
      {
        role: 'user',
        content: req.imageDataUrl
          ? [
              { type: 'text', text: req.user },
              { type: 'image_url', image_url: { url: req.imageDataUrl } },
            ]
          : req.user,
      },
    ],
  };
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
    body: JSON.stringify(buildChatBody(model, req)),
  });
  if (!res.ok) {
    console.warn('[Chestlist][AI] Provider reply not ok:', {
      provider: cfg.label ?? 'fallback',
      model,
      status: res.status,
    });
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
      console.warn('[Chestlist][AI] Provider call failed:', {
        provider: cfg.label ?? 'fallback',
        model,
        reason: err instanceof Error ? err.name : 'unknown',
      });
    }
  }
  return null;
}
