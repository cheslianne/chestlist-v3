/**
 * Personal expense-category learning. Pure functions, zero I/O.
 *
 * The app gets more accurate the more you use it, without any model training:
 * 1. Saved correction rules now also match inside longer titles
 *    ("jollibee" rule -> "Jollibee spaghetti").
 * 2. Past expenses vote on the category of a similar new expense.
 * 3. The most similar past expenses are sent to the AI as personal examples,
 *    so it follows your own conventions (e.g. coffee = Treats, not Food).
 */

export interface LearningRule {
  keyword: string;
  categoryId: string;
  subcategoryId: string | null;
}

export interface LearningHistoryItem {
  title: string;
  merchant?: string | null;
  categoryId?: string;
  subcategoryId?: string | null;
  /** True when you picked or changed the category yourself. */
  confirmed?: boolean;
  createdAt: number;
}

export interface LearningInput {
  description: string;
  merchant?: string | null;
}

export interface LearnedPrediction {
  categoryId: string;
  subcategoryId: string | null;
  confidence: number;
  subcategoryConfidence: number;
  /** How many past expenses or rules backed this prediction. */
  evidenceCount: number;
  kind: 'rule_exact' | 'rule_phrase' | 'history';
}

export interface FewShotExample {
  description: string;
  categoryKey: string;
  subcategoryKey: string | null;
}

const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'for',
  'from',
  'in',
  'of',
  'on',
  'the',
  'to',
  'with',
  'sa',
  'ng',
  'nang',
  'para',
  'pa',
  'na',
  'si',
  'ni',
  'ko',
  'mo',
  'yung',
  'ung',
  'php',
  'pesos',
  'peso',
]);

const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_HALF_LIFE_DAYS = 180;
const MIN_HISTORY_SIMILARITY = 0.5;

/** Lowercases, strips punctuation, amounts and currency signs, keeps letters of any script. */
export function normalizeLearningText(text: string | null | undefined): string {
  return (text ?? '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[₱$]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\b\d+(?:\s*(?:pcs|pc|x))?\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeLearningText(text: string | null | undefined): string[] {
  return normalizeLearningText(text)
    .split(' ')
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function containsPhrase(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

/** A rule is specific enough to match inside a longer title only if it is not a generic word. */
function isDistinctivePhrase(tokens: string[]): boolean {
  return tokens.length >= 2 || (tokens.length === 1 && tokens[0].length >= 4);
}

/**
 * Matches your saved correction rules. Exact match first, then a rule phrase found
 * inside the new title or merchant (longest rule wins so "grab food" beats "grab").
 */
export function matchLearnedRule(
  input: LearningInput,
  rules: readonly LearningRule[]
): LearnedPrediction | null {
  const desc = normalizeLearningText(input.description);
  const merchant = normalizeLearningText(input.merchant);
  if (!desc && !merchant) return null;

  for (const rule of rules) {
    const kw = normalizeLearningText(rule.keyword);
    if (kw && (kw === desc || (merchant && kw === merchant))) {
      return {
        categoryId: rule.categoryId,
        subcategoryId: rule.subcategoryId,
        confidence: 1,
        subcategoryConfidence: rule.subcategoryId ? 1 : 0,
        evidenceCount: 1,
        kind: 'rule_exact',
      };
    }
  }

  const descTokens = tokenizeLearningText(input.description);
  const merchantTokens = tokenizeLearningText(input.merchant);
  let best: { rule: LearningRule; size: number } | null = null;
  for (const rule of rules) {
    const ruleTokens = tokenizeLearningText(rule.keyword);
    if (!isDistinctivePhrase(ruleTokens)) continue;
    // A one-word rule only counts as the leading word (brands lead: "Grab papuntang ...",
    // "Jollibee spaghetti"), so a generic word like "load" can't hijack "beep card load".
    const hit =
      ruleTokens.length === 1
        ? descTokens[0] === ruleTokens[0] || merchantTokens[0] === ruleTokens[0]
        : containsPhrase(descTokens, ruleTokens) || containsPhrase(merchantTokens, ruleTokens);
    if (hit && (!best || ruleTokens.length > best.size)) {
      best = { rule, size: ruleTokens.length };
    }
  }
  if (!best) return null;
  return {
    categoryId: best.rule.categoryId,
    subcategoryId: best.rule.subcategoryId,
    confidence: 0.93,
    subcategoryConfidence: best.rule.subcategoryId ? 0.9 : 0,
    evidenceCount: 1,
    kind: 'rule_phrase',
  };
}

/** 0..1 similarity between a new expense and a past one. */
export function expenseSimilarity(input: LearningInput, past: LearningHistoryItem): number {
  const desc = normalizeLearningText(input.description);
  const merchant = normalizeLearningText(input.merchant);
  const pastTitle = normalizeLearningText(past.title);
  const pastMerchant = normalizeLearningText(past.merchant);
  if (desc && (desc === pastTitle || desc === pastMerchant)) return 1;
  if (merchant && (merchant === pastMerchant || merchant === pastTitle)) return 0.95;

  const a = new Set([
    ...tokenizeLearningText(input.description),
    ...tokenizeLearningText(input.merchant),
  ]);
  const b = new Set([...tokenizeLearningText(past.title), ...tokenizeLearningText(past.merchant)]);
  if (a.size === 0 || b.size === 0) return 0;

  let shared = 0;
  for (const t of a) if (b.has(t)) shared++;
  const jaccard = shared / (a.size + b.size - shared);

  // Same leading brand or place word ("jollibee ..." vs "jollibee ...") is a strong hint.
  const firstA = tokenizeLearningText(input.description)[0];
  const firstB = tokenizeLearningText(past.title)[0];
  const brandBoost = firstA && firstA === firstB && firstA.length >= 4 ? 0.6 : 0;

  return Math.max(jaccard, brandBoost);
}

function recencyWeight(createdAt: number, now: number): number {
  const ageDays = Math.max(0, (now - createdAt) / DAY_MS);
  return Math.max(0.25, Math.pow(0.5, ageDays / HISTORY_HALF_LIFE_DAYS));
}

/**
 * Lets your past expenses vote. Returns a prediction only when the evidence is
 * clear (one category dominates and there is enough of it); otherwise null so
 * the AI decides.
 */
export function predictFromHistory(
  input: LearningInput,
  history: readonly LearningHistoryItem[],
  now: number = Date.now()
): LearnedPrediction | null {
  const catWeights = new Map<string, number>();
  const subWeights = new Map<string, Map<string, number>>();
  const catCounts = new Map<string, number>();
  let total = 0;
  let strongConfirmedMatch: string | null = null;

  for (const past of history) {
    if (!past.categoryId) continue;
    const sim = expenseSimilarity(input, past);
    if (sim < MIN_HISTORY_SIMILARITY) continue;

    const weight = sim * (past.confirmed ? 2 : 1) * recencyWeight(past.createdAt, now);
    total += weight;
    catWeights.set(past.categoryId, (catWeights.get(past.categoryId) ?? 0) + weight);
    catCounts.set(past.categoryId, (catCounts.get(past.categoryId) ?? 0) + 1);
    if (sim >= 0.95 && past.confirmed) strongConfirmedMatch = past.categoryId;

    const subKey = past.subcategoryId ?? '__none__';
    const subs = subWeights.get(past.categoryId) ?? new Map<string, number>();
    subs.set(subKey, (subs.get(subKey) ?? 0) + weight);
    subWeights.set(past.categoryId, subs);
  }
  if (total === 0) return null;

  let winner = '';
  let winnerWeight = 0;
  for (const [cat, w] of catWeights) {
    if (w > winnerWeight) {
      winner = cat;
      winnerWeight = w;
    }
  }
  const share = winnerWeight / total;
  const count = catCounts.get(winner) ?? 0;
  const enoughEvidence = winnerWeight >= 1.5 || strongConfirmedMatch === winner;
  if (share < 0.7 || !enoughEvidence) return null;

  let subcategoryId: string | null = null;
  let subShare = 0;
  const subs = subWeights.get(winner);
  if (subs) {
    let bestSub = '';
    let bestSubWeight = 0;
    for (const [sub, w] of subs) {
      if (w > bestSubWeight) {
        bestSub = sub;
        bestSubWeight = w;
      }
    }
    subShare = bestSubWeight / winnerWeight;
    if (bestSub !== '__none__' && subShare >= 0.6) subcategoryId = bestSub;
  }

  const strength = Math.min(1, winnerWeight / 3);
  return {
    categoryId: winner,
    subcategoryId,
    confidence: Math.min(0.97, 0.62 + 0.35 * share * strength),
    subcategoryConfidence: subcategoryId ? Math.min(0.95, 0.55 + 0.4 * subShare * strength) : 0,
    evidenceCount: count,
    kind: 'history',
  };
}

/**
 * Picks the past expenses most useful to show the AI as personal examples:
 * the most similar ones first, then your recent manual corrections.
 */
export function selectFewShotExamples(
  input: LearningInput,
  history: readonly LearningHistoryItem[],
  resolveKeys: (
    categoryId: string,
    subcategoryId: string | null
  ) => { categoryKey: string; subcategoryKey: string | null } | null,
  limit = 8
): FewShotExample[] {
  const scored = history
    .filter((h) => h.categoryId && normalizeLearningText(h.title))
    .map((h) => ({ h, sim: expenseSimilarity(input, h) }));

  const similar = scored
    .filter((s) => s.sim >= 0.2)
    .sort((a, b) => b.sim - a.sim || b.h.createdAt - a.h.createdAt);
  const corrections = scored
    .filter((s) => s.h.confirmed && s.sim < 0.2)
    .sort((a, b) => b.h.createdAt - a.h.createdAt);

  const out: FewShotExample[] = [];
  const seen = new Set<string>();
  for (const { h } of [...similar, ...corrections]) {
    if (out.length >= limit) break;
    const norm = normalizeLearningText(h.title);
    if (seen.has(norm)) continue;
    const keys = resolveKeys(h.categoryId as string, h.subcategoryId ?? null);
    if (!keys) continue;
    seen.add(norm);
    out.push({
      description: h.title.trim().slice(0, 80),
      categoryKey: keys.categoryKey,
      subcategoryKey: keys.subcategoryKey,
    });
  }
  return out;
}
