import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryReminderStore } from '../../apps/api/src/services/reminderStore';
import { InMemoryCheckinStore } from '../../apps/api/src/services/checkinStore';
import type { PushPayload, PushResult, PushSender } from '../../apps/api/src/services/pushSender';

/** 2026-12-15 is a Tuesday; 2026-12-20 a Sunday. Times are Manila (UTC+8). */
const manila = (iso: string) => new Date(`${iso}+08:00`);

function setup(startAt: string) {
  const key = crypto.randomBytes(32).toString('hex');
  const store = new InMemoryReminderStore();
  const checkinStore = new InMemoryCheckinStore();
  const sent: Array<{ endpoint: string; payload: PushPayload }> = [];
  const results = new Map<string, PushResult>();
  const sender: PushSender = {
    publicKey: async () => 'BPublicKeyForTests',
    send: async (sub, payload) => {
      sent.push({ endpoint: sub.endpoint, payload });
      return results.get(sub.endpoint) ?? 'ok';
    },
  };
  let now = manila(startAt);
  const { app } = createApp({
    config: loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: key }),
    reminderStore: store,
    checkinStore,
    pushSender: sender,
    remindersNow: () => now,
    enableRateLimits: false,
    verifyToken: async () => ({ id: 'user-a', email: 'a@x.y' }),
  });
  return {
    app,
    store,
    checkinStore,
    sent,
    results,
    setNow: (iso: string) => (now = manila(iso)),
  };
}
const auth = { Authorization: 'Bearer a' };
const phone = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/phone-1',
  keys: {
    p256dh:
      'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  },
  deviceLabel: 'Infinix',
};

async function run(app: Parameters<typeof request>[0], store: InMemoryReminderStore) {
  const token = await store.putSecretIfMissing('reminders_cron_token', 'cron-secret');
  return request(app).post('/api/v1/reminders/run').set('X-Cron-Token', token).send({});
}

describe('Integration: reminders (ADR-039)', () => {
  it('shows default settings and the public key, and adds or removes a device', async () => {
    const { app } = setup('2026-12-15T07:00:00');
    const first = await request(app).get('/api/v1/reminders').set(auth).expect(200);
    expect(first.body.data).toMatchObject({
      publicKey: 'BPublicKeyForTests',
      devices: 0,
      settings: {
        morningTime: '08:00',
        nightTime: '21:00',
        billDaysBefore: [3],
        sundayTime: '19:00',
      },
    });
    await request(app).post('/api/v1/reminders/subscribe').set(auth).send(phone).expect(200);
    expect((await request(app).get('/api/v1/reminders').set(auth)).body.data.devices).toBe(1);
    await request(app)
      .post('/api/v1/reminders/unsubscribe')
      .set(auth)
      .send({ endpoint: phone.endpoint })
      .expect(200);
    expect((await request(app).get('/api/v1/reminders').set(auth)).body.data.devices).toBe(0);
  });

  it('only the timer with the right token can run reminders', async () => {
    const { app, store } = setup('2026-12-15T08:05:00');
    await request(app).post('/api/v1/reminders/run').send({}).expect(401);
    await store.putSecretIfMissing('reminders_cron_token', 'cron-secret');
    await request(app)
      .post('/api/v1/reminders/run')
      .set('X-Cron-Token', 'wrong')
      .send({})
      .expect(401);
  });

  it('sends the morning reminder once, and not after the check-in is done', async () => {
    const { app, store, checkinStore, sent, setNow } = setup('2026-12-15T08:05:00');
    await request(app).post('/api/v1/reminders/subscribe').set(auth).send(phone).expect(200);
    await store.saveSettings('user-a', { ...(await store.getSettings('user-a')), water: false });

    expect((await run(app, store)).status).toBe(200);
    expect(sent.map((s) => s.payload.title)).toEqual(['Good morning ☀️']);
    expect((await run(app, store)).status).toBe(200);
    expect(sent).toHaveLength(1); // not repeated

    // Next day: done before 8 AM → no reminder
    setNow('2026-12-16T07:30:00');
    await checkinStore.upsertCheckin('user-a', '2026-12-16', {
      energy: 4,
      markMorningDone: true,
    });
    setNow('2026-12-16T08:10:00');
    expect((await run(app, store)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it('reminds about a bill 3 days before with the amount', async () => {
    const { app, store, sent } = setup('2026-12-15T09:30:00');
    await request(app).post('/api/v1/reminders/subscribe').set(auth).send(phone).expect(200);
    await store.saveSettings('user-a', {
      ...(await store.getSettings('user-a')),
      water: false,
      checkins: false,
    });
    store.fixtures.debts.set('user-a', [
      { id: 'd1', title: 'Meralco', remainingCentavos: 124_000, dueDate: '2026-12-18' },
    ]);
    expect((await run(app, store)).status).toBe(200);
    expect(sent.map((s) => s.payload)).toEqual([
      {
        title: 'Meralco is due in 3 days',
        body: '₱1,240 left to pay · due Dec 18.',
        url: '/?open=debts',
        tag: 'bill-d1',
      },
    ]);
  });

  it('sends the Sunday summary with spending against the budget', async () => {
    const { app, store, sent } = setup('2026-12-20T19:02:00');
    await request(app).post('/api/v1/reminders/subscribe').set(auth).send(phone).expect(200);
    await store.saveSettings('user-a', {
      ...(await store.getSettings('user-a')),
      water: false,
      checkins: false,
    });
    store.fixtures.spent.set('user-a', 320_000);
    store.fixtures.budget.set('user-a', 400_000);
    expect((await run(app, store)).status).toBe(200);
    expect(sent[0].payload.title).toBe('Your week in Chestlist');
    expect(sent[0].payload.body).toMatch(/^Spent ₱3,200 of ₱4,000 · \d+-day check-in streak/);
  });

  it('removes a device the push service says is gone', async () => {
    const { app, results } = setup('2026-12-15T08:05:00');
    await request(app).post('/api/v1/reminders/subscribe').set(auth).send(phone).expect(200);
    results.set(phone.endpoint, 'gone');
    await request(app).post('/api/v1/reminders/test').set(auth).expect(200);
    expect((await request(app).get('/api/v1/reminders').set(auth)).body.data.devices).toBe(0);
  });
});
