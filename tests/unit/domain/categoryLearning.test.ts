import { describe, expect, it } from 'vitest';
import {
  expenseSimilarity,
  matchLearnedRule,
  normalizeLearningText,
  predictFromHistory,
  selectFewShotExamples,
  type LearningHistoryItem,
} from '../../../src/domain/categoryLearning';

const NOW = Date.UTC(2026, 11, 12);
const DAY = 24 * 60 * 60 * 1000;

function item(
  title: string,
  categoryId: string,
  opts: Partial<LearningHistoryItem> = {}
): LearningHistoryItem {
  return {
    title,
    categoryId,
    subcategoryId: null,
    confirmed: false,
    createdAt: NOW - DAY,
    ...opts,
  };
}

describe('normalizeLearningText', () => {
  it('drops amounts, currency signs and punctuation', () => {
    expect(normalizeLearningText('Jollibee ₱150 - Chickenjoy!!')).toBe('jollibee chickenjoy');
  });
});

describe('matchLearnedRule', () => {
  const rules = [
    { keyword: 'Jollibee', categoryId: 'treats', subcategoryId: null },
    { keyword: 'grab food', categoryId: 'food', subcategoryId: 'delivery' },
    { keyword: 'grab', categoryId: 'transport', subcategoryId: 'grab_taxi' },
    { keyword: 'load', categoryId: 'bills', subcategoryId: null },
  ];

  it('matches exactly with full confidence', () => {
    const hit = matchLearnedRule({ description: 'jollibee' }, rules);
    expect(hit?.categoryId).toBe('treats');
    expect(hit?.kind).toBe('rule_exact');
    expect(hit?.confidence).toBe(1);
  });

  it('matches a rule phrase inside a longer title', () => {
    const hit = matchLearnedRule({ description: 'Jollibee spaghetti with Ana' }, rules);
    expect(hit?.categoryId).toBe('treats');
    expect(hit?.kind).toBe('rule_phrase');
  });

  it('prefers the longest matching rule', () => {
    expect(matchLearnedRule({ description: 'Grab Food dinner' }, rules)?.categoryId).toBe('food');
    expect(matchLearnedRule({ description: 'Grab papuntang school' }, rules)?.categoryId).toBe(
      'transport'
    );
  });

  it('does not let short generic rules match inside other titles', () => {
    expect(matchLearnedRule({ description: 'beep card load' }, rules)).toBeNull();
  });
});

describe('predictFromHistory', () => {
  it('predicts when past expenses clearly agree', () => {
    const history = [
      item('Starbucks latte', 'treats', { subcategoryId: 'coffee' }),
      item('Starbucks frappe', 'treats', { subcategoryId: 'coffee' }),
      item('Starbucks', 'treats', { subcategoryId: 'coffee', confirmed: true }),
    ];
    const hit = predictFromHistory({ description: 'Starbucks cold brew' }, history, NOW);
    expect(hit?.categoryId).toBe('treats');
    expect(hit?.subcategoryId).toBe('coffee');
    expect(hit?.kind).toBe('history');
    expect(hit?.confidence).toBeGreaterThan(0.7);
  });

  it('trusts a single exact confirmed correction', () => {
    const history = [item('Mang Inasal', 'treats', { confirmed: true })];
    expect(predictFromHistory({ description: 'mang inasal' }, history, NOW)?.categoryId).toBe(
      'treats'
    );
  });

  it('stays silent when history is mixed or too thin', () => {
    const mixed = [item('7-Eleven snacks', 'food'), item('7-Eleven load', 'bills')];
    expect(predictFromHistory({ description: '7-Eleven' }, mixed, NOW)).toBeNull();

    const thin = [item('Shopee order', 'shopping')];
    expect(predictFromHistory({ description: 'Shopee case' }, thin, NOW)).toBeNull();
  });

  it('ignores unrelated expenses', () => {
    const history = [item('Jeep fare', 'transport'), item('Jeep fare', 'transport')];
    expect(predictFromHistory({ description: 'Netflix' }, history, NOW)).toBeNull();
  });

  it('lets recent habits outweigh very old ones', () => {
    const history = [
      item('Milk tea', 'food', { createdAt: NOW - 900 * DAY }),
      item('Milk tea', 'food', { createdAt: NOW - 900 * DAY }),
      item('Milk tea', 'treats', { createdAt: NOW - 2 * DAY }),
      item('Milk tea', 'treats', { createdAt: NOW - 3 * DAY }),
      item('Milk tea', 'treats', { createdAt: NOW - 4 * DAY }),
    ];
    expect(predictFromHistory({ description: 'milk tea' }, history, NOW)?.categoryId).toBe(
      'treats'
    );
  });
});

describe('expenseSimilarity', () => {
  it('scores same-brand expenses as similar', () => {
    expect(
      expenseSimilarity({ description: 'Jollibee burger' }, item('Jollibee chickenjoy', 'food'))
    ).toBeGreaterThanOrEqual(0.5);
    expect(
      expenseSimilarity({ description: 'Jollibee burger' }, item('Print module', 'school'))
    ).toBe(0);
  });
});

describe('selectFewShotExamples', () => {
  const resolve = (categoryId: string, subcategoryId: string | null) =>
    categoryId === 'archived' ? null : { categoryKey: categoryId, subcategoryKey: subcategoryId };

  it('puts similar expenses first, then recent corrections, without duplicates', () => {
    const history = [
      item('Print module', 'education', { confirmed: true, createdAt: NOW - 10 * DAY }),
      item('Jollibee chickenjoy', 'treats'),
      item('Jollibee chickenjoy', 'treats'),
      item('Kuya Jerry fishball', 'treats', { confirmed: true, createdAt: NOW - 2 * DAY }),
      item('Old category', 'archived', { confirmed: true }),
    ];
    const examples = selectFewShotExamples({ description: 'Jollibee fries' }, history, resolve, 3);
    expect(examples.map((e) => e.description)).toEqual([
      'Jollibee chickenjoy',
      'Kuya Jerry fishball',
      'Print module',
    ]);
  });
});
