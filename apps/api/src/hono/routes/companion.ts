import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { getManilaDateString } from '@chestlist/domain/dates';
import {
  CHESTY_CLOSET_CATALOG,
  computeNextCheckinStreak,
  computeStarsFromLedger,
  DAILY_CHECKIN_STARS,
  HABIT_BLOOM_STARS,
  resolveChestyStage,
  SAVINGS_DEPOSIT_STARS,
  SUNDAY_RESET_STARS,
} from '@chestlist/domain/companion';
import type { CompanionDashboardPayload } from '@chestlist/domain/types';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import type { PhaseFStore } from '../../services/phaseFStore.ts';
import { createHonoAuthMiddleware, createValidationHook, type HonoAuthEnv } from '../middleware.ts';

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(32).optional(),
  equippedHat: z.string().max(40).nullable().optional(),
  equippedAccessory: z.string().max(40).nullable().optional(),
  equippedAura: z.string().max(40).nullable().optional(),
});

const awardMilestoneSchema = z.object({
  kind: z.enum(['habit_bloom', 'sunday_reset', 'savings_deposit']),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

const MILESTONE_REWARDS = {
  habit_bloom: { stars: HABIT_BLOOM_STARS, label: 'Daily Habit Tree Full Bloom' },
  sunday_reset: { stars: SUNDAY_RESET_STARS, label: 'Sunday Reset Completed' },
  savings_deposit: { stars: SAVINGS_DEPOSIT_STARS, label: 'Alkansya Savings Deposit' },
} as const;

/**
 * Chesty's calm daily check-in: +5 Stars and the streak, once per Manila day. Shared by the
 * Chesty card and the night check-in (ADR-030), so both feed one streak.
 */
export async function performCalmCheckin(
  store: Pick<PhaseFStore, 'getCompanionProfile' | 'appendRewardEvent' | 'upsertCompanionProfile'>,
  userId: string,
  todayStr = getManilaDateString()
) {
  const current = await store.getCompanionProfile(userId);
  const streak = computeNextCheckinStreak({
    todayStr,
    lastCheckinDate: current.lastCheckinDate,
    currentStreak: current.currentStreak,
    bestStreak: current.bestStreak,
  });

  let starsAwarded = 0;
  if (!streak.alreadyCheckedInToday) {
    const resEvent = await store.appendRewardEvent(userId, {
      kind: 'daily_checkin',
      deltaStars: DAILY_CHECKIN_STARS,
      label: `Daily calm check-in (${todayStr})`,
      dedupeKey: `daily_checkin:${todayStr}`,
    });
    if (resEvent.inserted) starsAwarded = DAILY_CHECKIN_STARS;
    await store.upsertCompanionProfile(userId, {
      currentStreak: streak.currentStreak,
      bestStreak: streak.bestStreak,
      lastCheckinDate: streak.lastCheckinDate,
    });
  }
  return { streak, starsAwarded };
}

async function buildCompanionDashboard(
  store: PhaseFStore,
  userId: string
): Promise<CompanionDashboardPayload> {
  const todayStr = getManilaDateString();
  const [companion, events, unlockedItemIds] = await Promise.all([
    store.getCompanionProfile(userId),
    store.listRewardEvents(userId),
    store.listUnlockedItemIds(userId),
  ]);

  const { starsBalance, lifetimeStars } = computeStarsFromLedger(events);
  const stageMeta = resolveChestyStage(lifetimeStars);

  return {
    todayStr,
    companion,
    checkedInToday: companion.lastCheckinDate === todayStr,
    starsBalance,
    lifetimeStars,
    stageInfo: stageMeta.current,
    progressToNextPct: stageMeta.progressToNextPct,
    starsNeededForNext: stageMeta.starsNeededForNext,
    unlockedItemIds,
    catalog: [...CHESTY_CLOSET_CATALOG],
    recentEvents: events.slice(0, 15),
  };
}

export function createHonoCompanionRouter(options: {
  store: PhaseFStore;
  verifyToken: TokenVerifier;
}) {
  const { store, verifyToken } = options;
  const auth = createHonoAuthMiddleware(verifyToken);

  return new Hono<HonoAuthEnv>()
    .use('*', auth)
    .get('/', async (c) => {
      try {
        const payload = await buildCompanionDashboard(store, c.get('auth').userId);
        return c.json({ data: payload, error: null }, 200);
      } catch {
        return c.json(
          {
            data: null,
            error: {
              code: 'COMPANION_LOAD_ERROR',
              message: 'Could not load Chesty right now.',
            },
          },
          500
        );
      }
    })
    .post('/checkin', async (c) => {
      try {
        const userId = c.get('auth').userId;
        const { streak, starsAwarded } = await performCalmCheckin(store, userId);
        const dashboard = await buildCompanionDashboard(store, userId);
        return c.json(
          {
            data: {
              alreadyCheckedIn: streak.alreadyCheckedInToday,
              starsAwarded,
              dashboard,
            },
            error: null,
          },
          200
        );
      } catch {
        return c.json(
          {
            data: null,
            error: {
              code: 'COMPANION_CHECKIN_ERROR',
              message: 'Could not complete your check-in with Chesty right now.',
            },
          },
          500
        );
      }
    })
    .post(
      '/reward',
      zValidator(
        'json',
        awardMilestoneSchema,
        createValidationHook('INVALID_REWARD_EVENT', 'Invalid reward milestone.')
      ),
      async (c) => {
        try {
          const userId = c.get('auth').userId;
          const body = c.req.valid('json');
          const dateStr = body.date || getManilaDateString();
          const meta = MILESTONE_REWARDS[body.kind];
          const { inserted } = await store.appendRewardEvent(userId, {
            kind: body.kind,
            deltaStars: meta.stars,
            label: meta.label,
            dedupeKey: `${body.kind}:${dateStr}`,
          });
          const dashboard = await buildCompanionDashboard(store, userId);
          return c.json(
            {
              data: {
                awarded: inserted,
                starsAwarded: inserted ? meta.stars : 0,
                dashboard,
              },
              error: null,
            },
            200
          );
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'COMPANION_REWARD_ERROR',
                message: 'Could not record Chesty reward right now.',
              },
            },
            500
          );
        }
      }
    )
    .patch(
      '/profile',
      zValidator(
        'json',
        updateProfileSchema,
        createValidationHook(
          'INVALID_COMPANION_UPDATE',
          'Check Chesty’s name (1–32 characters) or chosen accessory.'
        )
      ),
      async (c) => {
        try {
          const userId = c.get('auth').userId;
          const body = c.req.valid('json');
          const unlocked = new Set(await store.listUnlockedItemIds(userId));

          const verifySlot = (
            itemId: string | null | undefined,
            slot: 'hat' | 'accessory' | 'aura'
          ) => {
            if (itemId == null) return true;
            const catalogItem = CHESTY_CLOSET_CATALOG.find(
              (i) => i.id === itemId && i.slot === slot
            );
            return Boolean(catalogItem && unlocked.has(itemId));
          };

          if (
            !verifySlot(body.equippedHat, 'hat') ||
            !verifySlot(body.equippedAccessory, 'accessory') ||
            !verifySlot(body.equippedAura, 'aura')
          ) {
            return c.json(
              {
                data: null,
                error: {
                  code: 'CLOSET_ITEM_LOCKED',
                  message: 'Unlock this Closet item with Stars first before equipping it.',
                },
              },
              403
            );
          }

          await store.upsertCompanionProfile(userId, body);
          const dashboard = await buildCompanionDashboard(store, userId);
          return c.json({ data: { dashboard }, error: null }, 200);
        } catch {
          return c.json(
            {
              data: null,
              error: {
                code: 'COMPANION_UPDATE_ERROR',
                message: 'Could not update Chesty right now.',
              },
            },
            500
          );
        }
      }
    )
    .post('/closet/:itemId/unlock', async (c) => {
      const itemId = c.req.param('itemId') || '';
      const catalogItem = CHESTY_CLOSET_CATALOG.find((i) => i.id === itemId);
      if (!catalogItem) {
        return c.json(
          {
            data: null,
            error: { code: 'CLOSET_ITEM_NOT_FOUND', message: 'Closet item not found.' },
          },
          404
        );
      }

      try {
        const userId = c.get('auth').userId;
        const unlocked = new Set(await store.listUnlockedItemIds(userId));
        if (unlocked.has(itemId)) {
          const dashboard = await buildCompanionDashboard(store, userId);
          return c.json({ data: { alreadyUnlocked: true, dashboard }, error: null }, 200);
        }

        const events = await store.listRewardEvents(userId);
        const { starsBalance } = computeStarsFromLedger(events);
        if (starsBalance < catalogItem.costStars) {
          return c.json(
            {
              data: null,
              error: {
                code: 'INSUFFICIENT_STARS',
                message: `You need ${catalogItem.costStars - starsBalance} more Stars to unlock ${catalogItem.label}.`,
              },
            },
            409
          );
        }

        if (catalogItem.costStars > 0) {
          await store.appendRewardEvent(userId, {
            kind: 'closet_unlock',
            deltaStars: -catalogItem.costStars,
            label: `Unlocked ${catalogItem.label}`,
            dedupeKey: `closet_unlock:${itemId}`,
          });
        }
        await store.unlockClosetItem(userId, itemId);

        const equipPatch =
          catalogItem.slot === 'hat'
            ? { equippedHat: itemId }
            : catalogItem.slot === 'accessory'
              ? { equippedAccessory: itemId }
              : { equippedAura: itemId };
        await store.upsertCompanionProfile(userId, equipPatch);

        const dashboard = await buildCompanionDashboard(store, userId);
        return c.json({ data: { alreadyUnlocked: false, dashboard }, error: null }, 201);
      } catch {
        return c.json(
          {
            data: null,
            error: {
              code: 'CLOSET_UNLOCK_ERROR',
              message: 'Could not unlock that Closet item right now.',
            },
          },
          500
        );
      }
    });
}
