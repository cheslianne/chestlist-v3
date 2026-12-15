import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../apps/api/src/app.ts';
import { loadServerConfig } from '../../apps/api/src/config.ts';

function createPhaseDTestApp() {
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  });

  return createApp({
    config,
    enableRateLimits: false,
    verifyToken: async (token) => {
      if (token === 'token-user-a') return { id: 'user-a', email: 'a@chestlist.app' };
      if (token === 'token-user-b') return { id: 'user-b', email: 'b@chestlist.app' };
      return null;
    },
  });
}

describe('Phase D API integration — Focus Timer, .ics Import & Android Health Sync Webhook', () => {
  it('logs focus sessions, computes Planned vs. Actual reflection, and isolates users', async () => {
    const { app } = createPhaseDTestApp();

    // Add a 60m planned block on 2026-12-09
    const blockRes = await request(app)
      .post('/api/v1/planner/time-blocks')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        planDate: '2026-12-09',
        title: 'Study Organic Chemistry',
        priority: 'high',
        startMinute: 540,
        endMinute: 600,
      });
    expect(blockRes.status).toBe(201);

    // Log a 25m focus session (1500s)
    const focusRes = await request(app)
      .post('/api/v1/planner/focus-sessions')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        sessionDate: '2026-12-09',
        timeBlockId: blockRes.body.data.timeBlock.id,
        label: 'Study Organic Chemistry',
        durationSeconds: 1500,
      });
    expect(focusRes.status).toBe(201);
    expect(focusRes.body.data.report.plannedMinutes).toBe(60);
    expect(focusRes.body.data.report.actualMinutes).toBe(25);

    // Reflect endpoint matches
    const reflectRes = await request(app)
      .get('/api/v1/planner/reflect?date=2026-12-09')
      .set('Authorization', 'Bearer token-user-a');
    expect(reflectRes.status).toBe(200);
    expect(reflectRes.body.data.focusSessions).toHaveLength(1);
    expect(reflectRes.body.data.report.actualMinutes).toBe(25);

    // User B cannot see or delete User A's focus session
    const userBReflect = await request(app)
      .get('/api/v1/planner/reflect?date=2026-12-09')
      .set('Authorization', 'Bearer token-user-b');
    expect(userBReflect.status).toBe(200);
    expect(userBReflect.body.data.focusSessions).toHaveLength(0);

    const userBDelete = await request(app)
      .delete(`/api/v1/planner/focus-sessions/${focusRes.body.data.session.id}`)
      .set('Authorization', 'Bearer token-user-b');
    expect(userBDelete.status).toBe(404);
  });

  it('previews, imports, deduplicates .ics timetable files and blocks payloads over 1 MB', async () => {
    const { app } = createPhaseDTestApp();

    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:math-201@uni.ph',
      'SUMMARY:MATH 201 Calculus',
      'DTSTART:20261210T080000',
      'DTEND:20261210T093000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:pe-101@uni.ph',
      'SUMMARY:PE 101 Badminton',
      'DTSTART:20261210T140000',
      'DTEND:20261210T150000',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    // Step 1: Preview
    const previewRes = await request(app)
      .post('/api/v1/planner/import-ics')
      .set('Authorization', 'Bearer token-user-a')
      .send({ icsContent, preview: true, referenceDate: '2026-12-09' });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.data.events).toHaveLength(2);

    // Step 2: Confirm & commit
    const commitRes = await request(app)
      .post('/api/v1/planner/import-ics')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        icsContent,
        preview: false,
        referenceDate: '2026-12-09',
        selectedUids: ['math-201@uni.ph', 'pe-101@uni.ph'],
      });
    expect(commitRes.status).toBe(201);
    expect(commitRes.body.data.importedCount).toBe(2);
    expect(commitRes.body.data.skippedDuplicates).toBe(0);

    // Step 3: Re-import same file -> idempotently skips duplicates!
    const repeatRes = await request(app)
      .post('/api/v1/planner/import-ics')
      .set('Authorization', 'Bearer token-user-a')
      .send({ icsContent, preview: false, referenceDate: '2026-12-09' });
    expect(repeatRes.status).toBe(201);
    expect(repeatRes.body.data.importedCount).toBe(0);
    expect(repeatRes.body.data.skippedDuplicates).toBe(2);

    // Step 4: Oversized .ics rejected with 413
    const hugeRes = await request(app)
      .post('/api/v1/planner/import-ics')
      .set('Authorization', 'Bearer token-user-a')
      .send({ icsContent: 'X'.repeat(1024 * 1024 + 50), preview: true });
    expect(hugeRes.status).toBe(413);
    expect(hugeRes.body.error.code).toBe('ICS_TOO_LARGE');
  });

  it('generates hashed Android Health Sync token, accepts webhook sleep payloads, and blocks revoked tokens', async () => {
    const { app } = createPhaseDTestApp();

    // Missing token -> 401
    const unauthRes = await request(app)
      .post('/api/v1/energy-cycle/health-sync')
      .send({ sleepMinutes: 460 });
    expect(unauthRes.status).toBe(401);

    // User A generates personal sync token
    const tokenRes = await request(app)
      .post('/api/v1/energy-cycle/health-sync/token')
      .set('Authorization', 'Bearer token-user-a');
    expect(tokenRes.status).toBe(201);
    const rawToken = tokenRes.body.data.token as string;
    expect(rawToken.startsWith('cl_hs_')).toBe(true);

    // Infinix Android MacroDroid webhook POSTs morning sleep metrics
    const syncRes = await request(app)
      .post('/api/v1/energy-cycle/health-sync')
      .set('X-Health-Sync-Token', rawToken)
      .send({
        logDate: '2026-12-09',
        sleepMinutes: 465,
        bedtime: '23:00',
        wakeTime: '06:45',
        sleepScore: 86,
        steps: 7120,
      });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.synced).toBe(true);
    expect(syncRes.body.data.source).toBe('webhook');

    // Verify User A's Energy dashboard reflects webhook sleep, while User B stays isolated
    const dashA = await request(app)
      .get('/api/v1/energy-cycle/dashboard?date=2026-12-09')
      .set('Authorization', 'Bearer token-user-a');
    expect(dashA.status).toBe(200);
    expect(dashA.body.data.dailyLog.sleepMinutes).toBe(465);
    expect(dashA.body.data.dailyLog.source).toBe('webhook');

    const dashB = await request(app)
      .get('/api/v1/energy-cycle/dashboard?date=2026-12-09')
      .set('Authorization', 'Bearer token-user-b');
    expect(dashB.status).toBe(200);
    expect(dashB.body.data.dailyLog).toBeNull();

    // Status shows lastSyncedAt populated
    const statusRes = await request(app)
      .get('/api/v1/energy-cycle/health-sync/status')
      .set('Authorization', 'Bearer token-user-a');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.configured).toBe(true);
    expect(statusRes.body.data.lastSyncedAt).toBeTruthy();

    // Revoke token -> webhook immediately returns 401
    const revokeRes = await request(app)
      .delete('/api/v1/energy-cycle/health-sync/token')
      .set('Authorization', 'Bearer token-user-a');
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.configured).toBe(false);

    const afterRevoke = await request(app)
      .post('/api/v1/energy-cycle/health-sync')
      .set('X-Health-Sync-Token', rawToken)
      .send({ logDate: '2026-12-09', sleepMinutes: 400 });
    expect(afterRevoke.status).toBe(401);
  });
});
