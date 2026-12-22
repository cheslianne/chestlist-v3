/**
 * Reads a grocery receipt photo into items and prices (ADR-063).
 *
 * Groq vision first (Zero Data Retention, same as the Huawei sleep screenshot, ADR-036),
 * Gemini as the backup. The photo is read in memory and never stored. She always checks
 * and edits the list before anything is logged, so a misread costs a correction, not money.
 */
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { ReceiptScan } from '@chestlist/domain/types';
import type { ServerConfig } from '../config.ts';
import { generateJsonWithFallbackProvider, isFallbackLlmConfigured } from './llmFallback.ts';

export type ReceiptImageMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type ReceiptReader = (imageBuffer: Buffer, mimeType: ReceiptImageMime) => Promise<ReceiptScan | null>;

const MAX_LINES = 60;
const MAX_LINE_CENTAVOS = 100_000_000; // ₱1,000,000

const RECEIPT_PROMPT =
  'Read this grocery or store receipt. Return JSON only. If it is not a receipt or no item prices can be read, set readable to false.';
const RECEIPT_INSTRUCTION = `You read Philippine store receipts for a personal budget app. List each purchased item once with the amount paid for that line in pesos (quantity already multiplied). Skip subtotal, VAT, change, cash tendered, discounts summary and loyalty lines. Use short readable item names, not codes. Also return the store name, the receipt date as YYYY-MM-DD if printed, and the grand total in pesos. Never invent items you cannot read.`;
const JSON_KEYS = `Keys: "readable" (boolean), "store" (string or null), "date" (YYYY-MM-DD or null), "items" (array of {"name": string, "price": number}), "total" (number or null).`;

function toCentavos(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  const c = Math.round(n * 100);
  return c > 0 && c <= MAX_LINE_CENTAVOS ? c : null;
}

/** Cleans one AI reading of a receipt; null when it isn't a readable receipt. */
export function normalizeReceiptExtraction(parsed: Record<string, unknown>): ReceiptScan | null {
  if (parsed.readable === false || !Array.isArray(parsed.items)) return null;
  const items = parsed.items
    .map((raw) => {
      const row = (raw ?? {}) as Record<string, unknown>;
      const name = typeof row.name === 'string' ? row.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
      const priceCentavos = toCentavos(row.price);
      return name && priceCentavos ? { name, priceCentavos } : null;
    })
    .filter((x): x is { name: string; priceCentavos: number } => x !== null)
    .slice(0, MAX_LINES);
  if (items.length === 0) return null;

  const date =
    typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date.trim())
      ? parsed.date.trim()
      : null;
  const store =
    typeof parsed.store === 'string' && parsed.store.trim()
      ? parsed.store.replace(/\s+/g, ' ').trim().slice(0, 80)
      : null;
  return { store, date, items, totalCentavos: toCentavos(parsed.total) };
}

/** True when at least one reader (Groq vision or Gemini) is configured. */
export function isReceiptReaderConfigured(config: ServerConfig): boolean {
  return Boolean(
    (isFallbackLlmConfigured(config.groqLlm) && config.groqVisionModel) || config.geminiApiKey
  );
}

export function createDefaultReceiptReader(config: ServerConfig): ReceiptReader {
  let client: GoogleGenAI | null = null;

  return async (imageBuffer, mimeType) => {
    let groqAnswered = false;
    // 1. Groq vision first; read in memory, never stored.
    if (isFallbackLlmConfigured(config.groqLlm) && config.groqVisionModel) {
      const groq = await generateJsonWithFallbackProvider(
        { ...config.groqLlm, models: [config.groqVisionModel] },
        {
          system: `${RECEIPT_INSTRUCTION}\n${JSON_KEYS}`,
          user: RECEIPT_PROMPT,
          imageDataUrl: `data:${mimeType};base64,${imageBuffer.toString('base64')}`,
          temperature: 0.1,
          maxTokens: 1500,
          timeoutMs: 20000,
        }
      );
      if (groq) {
        groqAnswered = true;
        const scan = normalizeReceiptExtraction(groq.json);
        if (scan) return scan;
      }
    }

    // 2. Gemini as the backup (also gets a second look when Groq couldn't read it).
    if (!config.geminiApiKey) {
      if (groqAnswered) return null;
      const err = new Error('No receipt reader is configured.');
      err.name = 'MissingApiKeyError';
      throw err;
    }
    client ??= new GoogleGenAI({ apiKey: config.geminiApiKey });

    let lastError: unknown = null;
    for (const model of Array.from(new Set([config.geminiPrimaryModel, config.geminiSecondaryModel]))) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await client.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                { text: RECEIPT_PROMPT },
                { inlineData: { mimeType, data: imageBuffer.toString('base64') } },
              ],
            },
          ],
          config: {
            abortSignal: controller.signal,
            systemInstruction: RECEIPT_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                readable: { type: Type.BOOLEAN },
                store: { type: Type.STRING, nullable: true },
                date: { type: Type.STRING, nullable: true },
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: { name: { type: Type.STRING }, price: { type: Type.NUMBER } },
                    required: ['name', 'price'],
                  },
                },
                total: { type: Type.NUMBER, nullable: true },
              },
              required: ['readable', 'items'],
            },
            ...(/^gemini-[34]/i.test(model)
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
              : {}),
          },
        });
        return normalizeReceiptExtraction(
          JSON.parse((response.text || '{}').trim()) as Record<string, unknown>
        );
      } catch (err) {
        lastError = err;
      } finally {
        clearTimeout(timeout);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Could not read the receipt.');
  };
}
