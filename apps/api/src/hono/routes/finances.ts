import { Hono, type Context } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import {
  adjustAccountBalanceInputSchema,
  createAccountInputSchema,
  createDebtInputSchema,
  createSavingsGoalInputSchema,
  createTransactionInputSchema,
  recordDebtPaymentInputSchema,
  recordGoalDepositInputSchema,
  recordGoalWithdrawalInputSchema,
  updateWeeklyBudgetInputSchema,
} from '@chestlist/domain/financeContracts';
import type { TokenVerifier } from '../../middleware/authJwt.ts';
import { FinanceDomainError, type FinanceStore } from '../../services/financeStore.ts';
import { createHonoAuthMiddleware, zodErrorHook, type HonoAuthEnv } from '../middleware.ts';

export type HonoFinanceEnv = HonoAuthEnv;

const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid resource identifier.'),
});

function parseUuidParam(c: Context) {
  const parsed = uuidParamSchema.safeParse({ id: c.req.param('id') });
  if (!parsed.success && 'error' in parsed) {
    return {
      id: null,
      response: c.json(
        {
          data: null,
          error: {
            code: 'VALIDATION_ERROR',
            message: parsed.error.issues[0]?.message ?? 'Invalid resource identifier.',
            issues: parsed.error.issues.map((issue) => ({
              path: issue.path.map((segment) => String(segment)),
              message: issue.message,
            })),
          },
        },
        400
      ),
    };
  }
  return { id: parsed.success ? parsed.data.id : '', response: null };
}

export function createHonoFinancesRouter(options: {
  store: FinanceStore;
  verifyToken: TokenVerifier;
}) {
  const { store, verifyToken } = options;
  const auth = createHonoAuthMiddleware(verifyToken);

  const app = new Hono<HonoFinanceEnv>()
    .onError((err, c) => {
      if (err instanceof FinanceDomainError) {
        return c.json({ data: null, error: { code: err.code, message: err.message } }, err.status);
      }
      return c.json(
        { data: null, error: { code: 'INTERNAL_ERROR', message: 'Unexpected finance error.' } },
        500
      );
    })
    .use('*', auth)
    .get('/snapshot', async (c) => {
      const snapshot = await store.getSnapshot(c.get('auth'));
      return c.json({ data: snapshot, error: null }, 200);
    })
    .post('/accounts', zValidator('json', createAccountInputSchema, zodErrorHook), async (c) => {
      const account = await store.createAccount(c.get('auth'), c.req.valid('json'));
      return c.json({ data: account, error: null }, 201);
    })
    .post(
      '/accounts/:id/balance',
      zValidator('json', adjustAccountBalanceInputSchema, zodErrorHook),
      async (c) => {
        const param = parseUuidParam(c);
        if (param.response) return param.response;
        const result = await store.adjustAccountBalance(
          c.get('auth'),
          param.id,
          c.req.valid('json')
        );
        return c.json({ data: result, error: null }, 200);
      }
    )
    .post(
      '/transactions',
      zValidator('json', createTransactionInputSchema, zodErrorHook),
      async (c) => {
        const body = c.req.valid('json');
        const idempotencyKey = c.req.header('idempotency-key')?.trim();
        const tx = await store.createTransaction(c.get('auth'), {
          ...body,
          externalRef: body.externalRef ?? idempotencyKey ?? undefined,
        });
        return c.json({ data: tx, error: null }, 201);
      }
    )
    .delete('/transactions/:id', zValidator('param', uuidParamSchema, zodErrorHook), async (c) => {
      const { id } = c.req.valid('param');
      const deleted = await store.deleteTransaction(c.get('auth'), id);
      if (!deleted) {
        return c.json(
          {
            data: null,
            error: { code: 'TRANSACTION_NOT_FOUND', message: 'Transaction not found.' },
          },
          404
        );
      }
      return c.json({ data: { deleted: true, id }, error: null }, 200);
    })
    .put('/budget', zValidator('json', updateWeeklyBudgetInputSchema, zodErrorHook), async (c) => {
      const { weeklyBudgetCentavos } = c.req.valid('json');
      const saved = await store.updateWeeklyBudget(c.get('auth'), weeklyBudgetCentavos);
      return c.json({ data: { weeklyBudgetCentavos: saved }, error: null }, 200);
    })
    .post('/goals', zValidator('json', createSavingsGoalInputSchema, zodErrorHook), async (c) => {
      const goal = await store.createGoal(c.get('auth'), c.req.valid('json'));
      return c.json({ data: goal, error: null }, 201);
    })
    .post(
      '/goals/:id/deposits',
      zValidator('json', recordGoalDepositInputSchema, zodErrorHook),
      async (c) => {
        const param = parseUuidParam(c);
        if (param.response) return param.response;
        const body = c.req.valid('json');
        const idempotencyKey = c.req.header('idempotency-key')?.trim();
        const result = await store.recordGoalDeposit(c.get('auth'), param.id, {
          ...body,
          externalRef: body.externalRef ?? idempotencyKey ?? undefined,
        });
        return c.json({ data: result, error: null }, 201);
      }
    )
    .post(
      '/goals/:id/withdrawals',
      zValidator('json', recordGoalWithdrawalInputSchema, zodErrorHook),
      async (c) => {
        const param = parseUuidParam(c);
        if (param.response) return param.response;
        const body = c.req.valid('json');
        const idempotencyKey = c.req.header('idempotency-key')?.trim();
        const result = await store.recordGoalWithdrawal(c.get('auth'), param.id, {
          ...body,
          externalRef: body.externalRef ?? idempotencyKey ?? undefined,
        });
        return c.json({ data: result, error: null }, 201);
      }
    )
    .post('/debts', zValidator('json', createDebtInputSchema, zodErrorHook), async (c) => {
      const debt = await store.createDebt(c.get('auth'), c.req.valid('json'));
      return c.json({ data: debt, error: null }, 201);
    })
    .post(
      '/debts/:id/payments',
      zValidator('json', recordDebtPaymentInputSchema, zodErrorHook),
      async (c) => {
        const param = parseUuidParam(c);
        if (param.response) return param.response;
        const body = c.req.valid('json');
        const idempotencyKey = c.req.header('idempotency-key')?.trim();
        const result = await store.recordDebtPayment(c.get('auth'), param.id, {
          ...body,
          externalRef: body.externalRef ?? idempotencyKey ?? undefined,
        });
        return c.json({ data: result, error: null }, 201);
      }
    );

  return app;
}
