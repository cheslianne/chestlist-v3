import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { getManilaDateString } from '@chestlist/domain/dates';
import { focusMinutesByCategory } from '@chestlist/domain/focus';

const key = crypto.randomBytes(32).toString('hex');
const { app } = createApp({
  config: loadServerConfig({ NODE_ENV: 'test', DIARY_ENCRYPTION_KEY: key }),
  enableRateLimits: false,
  verifyToken: async () => ({ id: 'user-a', email: 'a@x.y' }),
});
const as = { Authorization: 'Bearer a' };
const today = getManilaDateString();

describe('Focus timer labels (ADR-031)', () => {
  it('sums minutes per label and ignores unlabelled sessions', () => {
    expect(
      focusMinutesByCategory([
        { category: 'studies', durationSeconds: 1500 },
        { category: 'studies', durationSeconds: 1800 },
        { category: 'work', durationSeconds: 3600 },
        { category: null, durationSeconds: 999 },
      ])
    ).toEqual({ studies: 55, work: 60, learning: 0 });
  });

  it('saves the label and shows hours in the year grid', async () => {
    const saved = await request(app)
      .post('/api/v1/planner/focus-sessions')
      .set(as)
      .send({ sessionDate: today, label: 'Chapter 3', category: 'studies', durationSeconds: 3000 });
    expect(saved.status).toBe(201);
    expect(saved.body.data.session.category).toBe('studies');
    await request(app)
      .post('/api/v1/planner/focus-sessions')
      .set(as)
      .send({
        sessionDate: today,
        label: 'Added by hand',
        category: 'learning',
        durationSeconds: 1200,
      });

    const year = await request(app)
      .get(`/api/v1/checkins/year?year=${today.slice(0, 4)}`)
      .set(as);
    const day = year.body.data.days.find((d: { logDate: string }) => d.logDate === today);
    expect(day.focus).toEqual({ studies: 50, work: 0, learning: 20 });
  });

  it('rejects unknown labels', async () => {
    const res = await request(app)
      .post('/api/v1/planner/focus-sessions')
      .set(as)
      .send({ sessionDate: today, category: 'gaming', durationSeconds: 600 });
    expect(res.status).toBe(400);
  });
});
