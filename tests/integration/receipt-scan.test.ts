import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';
import type { ReceiptReader } from '../../apps/api/src/services/receiptReader';

const USERS: Record<string, { id: string; email: string }> = {
  'token-a': { id: 'user-a', email: 'ches@example.com' },
};

// A tiny but real PNG header followed by padding: enough for the magic-byte check.
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 1),
]).toString('base64');

function setup(receiptReader?: ReceiptReader) {
  const key = crypto.randomBytes(32).toString('hex');
  const { app } = createApp({
    config: loadServerConfig({
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:3000',
      DIARY_ENCRYPTION_KEY: key,
    }),
    lifeStore: new InMemoryLifeStore(key),
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
    receiptReader,
  });
  return app;
}
const A = { Authorization: 'Bearer token-a' };
const URL = '/api/v1/planner/groceries/scan-receipt';

describe('Integration: grocery receipt scan (ADR-063)', () => {
  it('returns the items it read and logs nothing by itself', async () => {
    let calls = 0;
    const app = setup(async (_buf, mime) => {
      calls += 1;
      expect(mime).toBe('image/png');
      return {
        store: 'Puregold',
        date: '2026-12-22',
        items: [{ name: 'Eggs', priceCentavos: 10850 }],
        totalCentavos: 10850,
      };
    });
    const res = await request(app).post(URL).set(A).send({ imageBase64: `data:image/png;base64,${PNG}` });
    expect(res.status).toBe(200);
    expect(res.body.data.scan.items).toEqual([{ name: 'Eggs', priceCentavos: 10850 }]);
    expect(calls).toBe(1);

    const meals = await request(app).get('/api/v1/planner/meals?date=2026-12-22').set(A);
    expect(meals.body.data.groceries).toEqual([]);
  });

  it('refuses files that are not real images, and needs sign-in', async () => {
    const app = setup(async () => null);
    const fake = Buffer.from('this is not an image at all, just text').toString('base64');
    expect((await request(app).post(URL).set(A).send({ imageBase64: fake })).status).toBe(400);
    expect((await request(app).post(URL).send({ imageBase64: PNG })).status).toBe(401);
  });

  it('says so when the photo is not a readable receipt, or no reader is set up', async () => {
    expect((await request(setup(async () => null)).post(URL).set(A).send({ imageBase64: PNG })).status).toBe(422);
    expect((await request(setup()).post(URL).set(A).send({ imageBase64: PNG })).status).toBe(503);
  });
});
