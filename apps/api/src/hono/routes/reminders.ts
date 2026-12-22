/**
 * Reminders API (ADR-039) on Hono v4.
 *   GET  /api/v1/reminders              settings + public key + device count
 *   PUT  /api/v1/reminders/settings     save times and switches
 *   POST /api/v1/reminders/subscribe    add this phone/browser
 *   POST /api/v1/reminders/unsubscribe  remove it
 *   POST /api/v1/reminders/test         send "Reminders are on" to my devices
 *   POST /api/v1/reminders/run          called every 5 min by pg_cron (X-Cron-Token)
 * Logs record counts only, never reminder text, endpoints or tokens.
 */
import crypto from 'node:crypto';
import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { addCalendarDays, getManilaDateString } from '@chestlist/domain/dates';
import {
  dueReminders,
  normalizeReminderSettings,
  weekStart,
  type ReminderContext,
} from '@chestlist/domain/reminders';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { CheckinStore } from '../../services/checkinStore.ts';
import type { LifeStore } from '../../services/lifeStore.ts';
import type { PhaseFStore } from '../../services/phaseFStore.ts';
import type { PushSender } from '../../services/pushSender.ts';
import type { ReminderStore } from '../../services/reminderStore.ts';
import { createHonoAuthMiddleware, createValidationHook, type HonoAuthEnv } from '../middleware.ts';

/** The browsers' own notification services: Chrome and Android, Firefox, Safari, Edge. */
const PUSH_HOST_RE =
  /(^|\.)(googleapis\.com|google\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;

/** The server posts to this address, so it may only be a real notification service (ADR-067). */
export function isPushServiceUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && PUSH_HOST_RE.test(u.hostname);
  } catch {
    return false;
  }
}

const subscribeSchema = z.object({
  endpoint: z.string().max(2000).refine(isPushServiceUrl),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
  deviceLabel: z.string().max(60).optional(),
});
const unsubscribeSchema = z.object({ endpoint: z.string().url().max(2000) });
const settingsSchema = z.record(z.string(), z.unknown());

/** Manila wall-clock minutes since midnight. */
function manilaMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function createHonoRemindersRouter(options: {
  store: ReminderStore;
  sender: PushSender;
  checkinStore: CheckinStore;
  lifeStore: LifeStore;
  phaseFStore: PhaseFStore;
  verifyToken: TokenVerifier;
  /** For tests: the clock. */
  now?: () => Date;
}) {
  const { store, sender, checkinStore, lifeStore, phaseFStore, verifyToken } = options;
  const clock = options.now ?? (() => new Date());
  const auth = createHonoAuthMiddleware(verifyToken);

  async function contextFor(userId: string, now: Date): Promise<ReminderContext> {
    const date = getManilaDateString(now);
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    const [checkin, plan, debts] = await Promise.all([
      checkinStore.getCheckin(userId, date).catch(() => null),
      lifeStore.getDailyPlan(userId, date).catch(() => null),
      store.listOpenDebts(userId).catch(() => []),
    ]);
    const week = {
      spentCentavos: 0,
      budgetCentavos: null as number | null,
      checkinStreak: 0,
      steps: null as number | null,
    };
    if (weekday === 0) {
      const monday = weekStart(date);
      const [spent, budget, profile, logs] = await Promise.all([
        store
          .weekSpentCentavos(
            userId,
            `${monday}T00:00:00+08:00`,
            `${addCalendarDays(date, 1)}T00:00:00+08:00`
          )
          .catch(() => 0),
        store.weeklyBudgetCentavos(userId).catch(() => null),
        phaseFStore.getCompanionProfile(userId).catch(() => null),
        lifeStore.listDailyEnergyLogs(userId, monday, date).catch(() => []),
      ]);
      const steps = logs.map((l) => l.steps).filter((n): n is number => typeof n === 'number');
      Object.assign(week, {
        spentCentavos: spent,
        budgetCentavos: budget,
        checkinStreak: profile?.currentStreak ?? 0,
        steps: steps.length ? steps.reduce((a, b) => a + b, 0) : null,
      });
    }
    return {
      date,
      minutesNow: manilaMinutes(now),
      weekday,
      morningDone: Boolean(checkin?.morningDoneAt),
      nightDone: Boolean(checkin?.nightDoneAt),
      waterCups: plan?.hydrationCups ?? 0,
      waterGoal: plan?.hydrationTarget || 8,
      debts,
      week,
    };
  }

  let running = false;

  return new Hono<HonoAuthEnv>()
    .get('/', auth, async (c) => {
      try {
        const userId = c.get('auth').userId;
        const [settings, devices, publicKey] = await Promise.all([
          store.getSettings(userId),
          store.listSubscriptions(userId),
          sender.publicKey().catch(() => null),
        ]);
        return c.json({ data: { settings, devices: devices.length, publicKey }, error: null }, 200);
      } catch {
        return c.json(
          {
            data: null,
            error: {
              code: 'REMINDERS_UNAVAILABLE',
              message: 'Could not load reminders right now.',
            },
          },
          500
        );
      }
    })
    .put(
      '/settings',
      auth,
      zValidator(
        'json',
        settingsSchema,
        createValidationHook('INVALID_SETTINGS', 'Invalid reminder settings.')
      ),
      async (c) => {
        try {
          const saved = await store.saveSettings(
            c.get('auth').userId,
            normalizeReminderSettings(c.req.valid('json'))
          );
          return c.json({ data: { settings: saved }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'REMINDERS_UNAVAILABLE',
                message: 'Could not save reminders right now.',
              },
            },
            500
          );
        }
      }
    )
    .post(
      '/subscribe',
      auth,
      zValidator(
        'json',
        subscribeSchema,
        createValidationHook('INVALID_SUBSCRIPTION', 'This device could not be added.')
      ),
      async (c) => {
        try {
          const { deviceLabel, ...sub } = c.req.valid('json');
          await store.addSubscription(c.get('auth').userId, sub, deviceLabel ?? '');
          return c.json({ data: { ok: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'REMINDERS_UNAVAILABLE',
                message: 'Could not turn on reminders right now.',
              },
            },
            500
          );
        }
      }
    )
    .post(
      '/unsubscribe',
      auth,
      zValidator(
        'json',
        unsubscribeSchema,
        createValidationHook('INVALID_SUBSCRIPTION', 'Invalid device.')
      ),
      async (c) => {
        try {
          await store.removeSubscription(c.get('auth').userId, c.req.valid('json').endpoint);
          return c.json({ data: { ok: true }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'REMINDERS_UNAVAILABLE',
                message: 'Could not turn off reminders right now.',
              },
            },
            500
          );
        }
      }
    )
    .post('/test', auth, async (c) => {
      try {
        const subs = await store.listSubscriptions(c.get('auth').userId);
        let delivered = 0;
        for (const s of subs) {
          const result = await sender.send(s.subscription, {
            title: 'Reminders are on 🔔',
            body: 'This is how Chestlist will nudge you. Tap to open Chestlist.',
            url: '/',
            tag: 'test',
          });
          if (result === 'ok') {
            delivered += 1;
            await store.markSent(s.id);
          } else {
            await store.markFailed(s.id, result === 'gone');
          }
        }
        console.info('[Chestlist][Reminders] test', { devices: subs.length, delivered });
        return c.json({ data: { devices: subs.length, delivered }, error: null }, 200);
      } catch {
        return c.json(
          {
            data: null,
            error: {
              code: 'REMINDERS_UNAVAILABLE',
              message: 'Could not send a test right now.',
            },
          },
          500
        );
      }
    })
    .post('/run', async (c) => {
      const token = c.req.header('x-cron-token') ?? '';
      const expected = await store.getSecret('reminders_cron_token').catch(() => null);
      if (!expected || !token || !sameToken(token, expected)) {
        return c.json(
          { data: null, error: { code: 'UNAUTHORIZED', message: 'Not allowed.' } },
          401
        );
      }
      if (running) return c.json({ data: { skipped: true }, error: null }, 200);
      running = true;
      const now = clock();
      let users = 0;
      let reminders = 0;
      let delivered = 0;
      try {
        for (const userId of await store.listUserIdsWithSubscriptions()) {
          users += 1;
          const [settings, ctx] = await Promise.all([
            store.getSettings(userId),
            contextFor(userId, now),
          ]);
          const candidates = dueReminders(settings, ctx, new Set());
          if (candidates.length === 0) continue;
          const already = await store.sentKeys(
            userId,
            candidates.map((cand) => cand.key)
          );
          const due = candidates.filter((cand) => !already.has(cand.key));
          if (due.length === 0) continue;
          const subs = await store.listSubscriptions(userId);
          const sentKeys: string[] = [];
          for (const r of due) {
            let ok = false;
            for (const s of subs) {
              const result = await sender.send(s.subscription, {
                title: r.title,
                body: r.body,
                url: r.url,
                tag: r.tag,
              });
              if (result === 'ok') {
                ok = true;
                delivered += 1;
                await store.markSent(s.id);
              } else {
                await store.markFailed(s.id, result === 'gone');
              }
            }
            if (ok) sentKeys.push(r.key);
          }
          reminders += sentKeys.length;
          await store.logSent(userId, sentKeys);
        }
        if (reminders > 0) {
          console.info('[Chestlist][Reminders] run', { users, reminders, delivered });
        }
        return c.json({ data: { users, reminders, delivered }, error: null }, 200);
      } catch {
        console.warn('[Chestlist][Reminders] run failed', { users, reminders });
        return c.json(
          { data: null, error: { code: 'REMINDERS_RUN_FAILED', message: 'Reminder run failed.' } },
          500
        );
      } finally {
        running = false;
      }
    });
}
