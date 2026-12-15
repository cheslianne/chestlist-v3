import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app';
import { loadServerConfig } from '../../apps/api/src/config';
import { InMemoryLifeStore } from '../../apps/api/src/services/lifeStore';

const USERS: Record<string, { id: string; email: string }> = {
  'token-user-a': { id: 'user-a', email: 'ches@example.com' },
  'token-user-b': { id: 'user-b', email: 'friend@example.com' },
};

function setupPlannerServer() {
  const encKey = crypto.randomBytes(32).toString('hex');
  const config = loadServerConfig({
    NODE_ENV: 'test',
    DIARY_ENCRYPTION_KEY: encKey,
  });
  const lifeStore = new InMemoryLifeStore(encKey);

  const { app } = createApp({
    config,
    lifeStore,
    enableRateLimits: false,
    verifyToken: async (token) => USERS[token] ?? null,
  });

  return { app, lifeStore };
}

describe('Integration: Planner, Projects, Time Blocks & Sunday Reset History (R-38, R-39, ADR-014)', () => {
  it('supports Daily Plan, Time Blocks validation, Projects, and Tasks CRUD with user isolation', async () => {
    const { app } = setupPlannerServer();

    // Create a project
    const projRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Midterms Prep', lifeArea: 'career', targetDate: '2026-12-20' });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body.data.project.id as string;

    // Create a linked task
    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        title: 'Finish Chapter 4 deck',
        projectId,
        priority: 'very_high',
        isTopThree: true,
        scheduledDate: '2026-12-09',
        estimatedMinutes: 45,
      });
    expect(taskRes.status).toBe(201);

    // Rejects invalid time block where end <= start
    const badBlock = await request(app)
      .post('/api/v1/planner/time-blocks')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        planDate: '2026-12-09',
        title: 'Invalid block',
        startMinute: 600,
        endMinute: 540,
      });
    expect(badBlock.status).toBe(400);

    // Creates valid time block & saves daily plan hydration/affirmation
    const goodBlock = await request(app)
      .post('/api/v1/planner/time-blocks')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        planDate: '2026-12-09',
        title: 'Deep Study',
        startMinute: 570,
        endMinute: 630,
        priority: 'high',
      });
    expect(goodBlock.status).toBe(201);

    const planSave = await request(app)
      .put('/api/v1/planner/daily/2026-12-09')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        affirmation: 'Calm progress counts.',
        hydrationCups: 6,
        eodWin: 'Finished slides early',
      });
    expect(planSave.status).toBe(200);
    expect(planSave.body.data.dailyPlan.hydrationCups).toBe(6);

    // User B cannot see User A's tasks or projects
    const userBDash = await request(app)
      .get('/api/v1/planner/dashboard?date=2026-12-09')
      .set('Authorization', 'Bearer token-user-b');
    expect(userBDash.status).toBe(200);
    expect(userBDash.body.data.tasks).toHaveLength(0);
    expect(userBDash.body.data.projects).toHaveLength(0);
  });

  it('records immutable Sunday Reset snapshot with unaccomplished dispositions and moves tasks accurately', async () => {
    const { app } = setupPlannerServer();

    // Seed 1 done task + 3 unaccomplished tasks inside week Mon 2026-12-07 .. Sun 2026-12-13
    const tDone = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Completed lab', status: 'done', scheduledDate: '2026-12-08' });
    const tMove = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Carry me forward', priority: 'high', scheduledDate: '2026-12-10' });
    const tInbox = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'Someday idea', priority: 'low', scheduledDate: '2026-12-11' });
    const tArchive = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', 'Bearer token-user-a')
      .send({ title: 'No longer needed', priority: 'medium', scheduledDate: '2026-12-12' });

    expect(tDone.status).toBe(201);
    const moveId = tMove.body.data.task.id as string;
    const inboxId = tInbox.body.data.task.id as string;
    const archiveId = tArchive.body.data.task.id as string;

    // 1. Preview Sunday Reset on Sunday 2026-12-13
    const preview = await request(app)
      .get('/api/v1/reviews/sunday-reset?week=2026-12-13')
      .set('Authorization', 'Bearer token-user-a');
    expect(preview.status).toBe(200);
    expect(preview.body.data.isSunday).toBe(true);
    expect(preview.body.data.completedTasks).toHaveLength(1);
    expect(preview.body.data.unaccomplishedTasks).toHaveLength(3);
    expect(preview.body.data.financeTimingNote).toContain('11:59 PM');

    // 2. Complete Sunday Reset with explicit per-task dispositions
    const complete = await request(app)
      .post('/api/v1/reviews/sunday-reset/complete')
      .set('Authorization', 'Bearer token-user-a')
      .send({
        weekDate: '2026-12-13',
        dispositions: {
          [moveId]: 'moved_next_week',
          [inboxId]: 'inbox',
          [archiveId]: 'archived',
        },
        nextWeekFocus: 'Calm finals review',
        reflectionNote: 'Good pacing overall',
        totalSpentCentavos: 120000,
        closingBalanceCentavos: 450000,
      });

    expect(complete.status).toBe(200);
    expect(complete.body.data.updatedTasksCount).toBe(3);
    expect(complete.body.data.review.tasksCompletedCount).toBe(1);
    expect(complete.body.data.review.tasksUnaccomplishedCount).toBe(3);
    expect(complete.body.data.review.unaccomplishedItems).toHaveLength(3);

    // 3. Verify each task reflects its chosen disposition
    const tasksAfter = await request(app)
      .get('/api/v1/tasks')
      .set('Authorization', 'Bearer token-user-a');
    const tasksList = tasksAfter.body.data.tasks as Array<{
      id: string;
      scheduledDate: string | null;
      deferredFromWeek: string | null;
    }>;

    const movedTask = tasksList.find((t) => t.id === moveId);
    const inboxTask = tasksList.find((t) => t.id === inboxId);
    const archivedTask = tasksList.find((t) => t.id === archiveId);

    expect(movedTask?.scheduledDate).toBe('2026-12-14'); // Monday of next week
    expect(movedTask?.deferredFromWeek).toBe('2026-12-07');
    expect(inboxTask?.scheduledDate).toBeNull();
    expect(archivedTask).toBeUndefined();

    // 4. Verify immutable weekly review history persists all 3 unaccomplished records
    const history = await request(app)
      .get('/api/v1/reviews/weekly')
      .set('Authorization', 'Bearer token-user-a');
    expect(history.status).toBe(200);
    expect(history.body.data.reviews).toHaveLength(1);
    expect(history.body.data.reviews[0].unaccomplishedItems).toHaveLength(3);
  });
});
