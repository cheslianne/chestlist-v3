import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../middleware/authJwt.ts';
import type { PhaseFStore } from '../services/phaseFStore.ts';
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

const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(32).optional(),
  equippedHat: z.string().max(40).nullable().optional(),
  equippedAccessory: z.string().max(40).nullable().optional(),
  equippedAura: z.string().max(40).nullable().optional(),
});

const awardMilestoneSchema = z.object({
  kind: z.enum(['habit_bloom', 'sunday_reset', 'savings_deposit']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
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

export function createCompanionRouter(options: {
  store: PhaseFStore;
  authJwt: RequestHandler;
}): Router {
  const { store, authJwt } = options;
  const router = Router();

  // 1. Get Chesty Companion Dashboard, Stars Balance (from Append-Only Ledger) & Closet
  router.get('/', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const payload = await buildCompanionDashboard(store, req.authUser!.id);
      res.json({ data: payload, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'COMPANION_LOAD_ERROR',
          message: 'Could not load Chesty right now.',
        },
      });
    }
  });

  // 2. Calm Daily Check-In (+5 Stars once per Manila calendar day, R-32 & R-33)
  router.post('/checkin', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.authUser!.id;
      const { streak, starsAwarded } = await performCalmCheckin(store, userId);

      const dashboard = await buildCompanionDashboard(store, userId);
      res.json({
        data: {
          alreadyCheckedIn: streak.alreadyCheckedInToday,
          starsAwarded,
          dashboard,
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'COMPANION_CHECKIN_ERROR',
          message: 'Could not complete your check-in with Chesty right now.',
        },
      });
    }
  });

  // 3. Award Idempotent Milestone Stars (Habit Bloom, Sunday Reset, Savings Deposit — R-33)
  router.post('/reward', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = awardMilestoneSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: { code: 'INVALID_REWARD_EVENT', message: 'Invalid reward milestone.' },
      });
      return;
    }

    try {
      const userId = req.authUser!.id;
      const dateStr = parsed.data.date || getManilaDateString();
      const meta = MILESTONE_REWARDS[parsed.data.kind];
      const { inserted } = await store.appendRewardEvent(userId, {
        kind: parsed.data.kind,
        deltaStars: meta.stars,
        label: meta.label,
        dedupeKey: `${parsed.data.kind}:${dateStr}`,
      });
      const dashboard = await buildCompanionDashboard(store, userId);
      res.json({
        data: {
          awarded: inserted,
          starsAwarded: inserted ? meta.stars : 0,
          dashboard,
        },
        error: null,
      });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'COMPANION_REWARD_ERROR',
          message: 'Could not record Chesty reward right now.',
        },
      });
    }
  });

  // 4. Rename Chesty or Equip Owned Closet Items (R-34)
  router.patch('/profile', authJwt, async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateProfileSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        data: null,
        error: {
          code: 'INVALID_COMPANION_UPDATE',
          message: 'Check Chesty’s name (1–32 characters) or chosen accessory.',
        },
      });
      return;
    }

    try {
      const userId = req.authUser!.id;
      const unlocked = new Set(await store.listUnlockedItemIds(userId));

      const verifySlot = (itemId: string | null | undefined, slot: 'hat' | 'accessory' | 'aura') => {
        if (itemId == null) return true;
        const catalogItem = CHESTY_CLOSET_CATALOG.find((i) => i.id === itemId && i.slot === slot);
        return Boolean(catalogItem && unlocked.has(itemId));
      };

      if (
        !verifySlot(parsed.data.equippedHat, 'hat') ||
        !verifySlot(parsed.data.equippedAccessory, 'accessory') ||
        !verifySlot(parsed.data.equippedAura, 'aura')
      ) {
        res.status(403).json({
          data: null,
          error: {
            code: 'CLOSET_ITEM_LOCKED',
            message: 'Unlock this Closet item with Stars first before equipping it.',
          },
        });
        return;
      }

      await store.upsertCompanionProfile(userId, parsed.data);
      const dashboard = await buildCompanionDashboard(store, userId);
      res.json({ data: { dashboard }, error: null });
    } catch {
      res.status(500).json({
        data: null,
        error: {
          code: 'COMPANION_UPDATE_ERROR',
          message: 'Could not update Chesty right now.',
        },
      });
    }
  });

  // 5. Unlock a Closet Item using Append-Only Stars Ledger (R-33, R-34)
  router.post(
    '/closet/:itemId/unlock',
    authJwt,
    async (req: AuthenticatedRequest, res: Response) => {
      const itemId = String(req.params.itemId || '');
      const catalogItem = CHESTY_CLOSET_CATALOG.find((i) => i.id === itemId);
      if (!catalogItem) {
        res.status(404).json({
          data: null,
          error: { code: 'CLOSET_ITEM_NOT_FOUND', message: 'Closet item not found.' },
        });
        return;
      }

      try {
        const userId = req.authUser!.id;
        const unlocked = new Set(await store.listUnlockedItemIds(userId));
        if (unlocked.has(itemId)) {
          const dashboard = await buildCompanionDashboard(store, userId);
          res.json({ data: { alreadyUnlocked: true, dashboard }, error: null });
          return;
        }

        const events = await store.listRewardEvents(userId);
        const { starsBalance } = computeStarsFromLedger(events);
        if (starsBalance < catalogItem.costStars) {
          res.status(409).json({
            data: null,
            error: {
              code: 'INSUFFICIENT_STARS',
              message: `You need ${catalogItem.costStars - starsBalance} more Stars to unlock ${catalogItem.label}.`,
            },
          });
          return;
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

        // Auto-equip the freshly unlocked item in its slot
        const equipPatch =
          catalogItem.slot === 'hat'
            ? { equippedHat: itemId }
            : catalogItem.slot === 'accessory'
              ? { equippedAccessory: itemId }
              : { equippedAura: itemId };
        await store.upsertCompanionProfile(userId, equipPatch);

        const dashboard = await buildCompanionDashboard(store, userId);
        res.status(201).json({ data: { alreadyUnlocked: false, dashboard }, error: null });
      } catch {
        res.status(500).json({
          data: null,
          error: {
            code: 'CLOSET_UNLOCK_ERROR',
            message: 'Could not unlock that Closet item right now.',
          },
        });
      }
    }
  );

  return router;
}
