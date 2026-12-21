import { z } from 'zod';

/**
 * Shared pure Zod contracts for the Hono /api/v1/finances API and typed RPC client.
 * All PHP monetary amounts are strictly integer centavos (BIGINT-safe positive integers).
 */

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.');

export const positiveCentavosSchema = z
  .number()
  .int('Amount must be integer centavos.')
  .positive('Amount must be greater than zero centavos.')
  .max(999_999_999_999, 'Amount exceeds supported range.');

export const nonNegativeCentavosSchema = z
  .number()
  .int('Amount must be integer centavos.')
  .min(0, 'Amount cannot be negative.')
  .max(999_999_999_999, 'Amount exceeds supported range.');

export const signedCentavosSchema = z
  .number()
  .int('Amount must be integer centavos.')
  .min(-999_999_999_999)
  .max(999_999_999_999);

export const accountTypeSchema = z.enum(['bank', 'ewallet', 'digital_bank', 'cash_stash']);

export const createAccountInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  nickname: z.string().trim().max(80).optional(),
  type: accountTypeSchema,
  openingBalanceCentavos: signedCentavosSchema.default(0),
  last4: z
    .string()
    .trim()
    .regex(/^\d{1,4}$/, 'last4 may contain at most 4 digits.')
    .optional(),
  cardColor: z.string().trim().max(24).optional(),
  textColor: z.string().trim().max(24).optional(),
  icon: z.string().trim().max(40).optional(),
});

export const adjustAccountBalanceInputSchema = z.object({
  targetBalanceCentavos: signedCentavosSchema,
  confirmedDate: isoDateSchema.optional(),
  note: z.string().trim().max(240).optional(),
});

export const createTransactionInputSchema = z.object({
  accountId: z.string().uuid().optional(),
  toAccountId: z.string().uuid().optional(),
  type: z.enum(['expense', 'income', 'transfer', 'savings_deposit', 'debt_payment', 'adjustment']),
  direction: z.enum(['inflow', 'outflow']),
  amountCentavos: positiveCentavosSchema,
  description: z.string().trim().min(1).max(200),
  merchant: z.string().trim().max(120).optional(),
  category: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{1,80}$/, 'Category must be a lowercase key.')
    .default('others'),
  date: isoDateSchema.optional(),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .optional(),
  note: z.string().trim().max(400).optional(),
  source: z.enum(['manual', 'sms_paste', 'csv', 'system']).default('manual'),
  externalRef: z.string().trim().max(120).optional(),
});

export const updateWeeklyBudgetInputSchema = z.object({
  weeklyBudgetCentavos: nonNegativeCentavosSchema,
});

export const createSavingsGoalInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  targetCentavos: positiveCentavosSchema,
  startDate: isoDateSchema.optional(),
  deadline: isoDateSchema,
  backingAccount: z.string().trim().min(1).max(80),
  containerSkin: z
    .enum(['glass jar', 'bamboo', 'piggy bank', 'treasure chest', 'tin can'])
    .default('glass jar'),
  note: z.string().trim().max(300).optional(),
  emoji: z.string().trim().max(16).optional(),
});

export const recordGoalDepositInputSchema = z.object({
  amountCentavos: positiveCentavosSchema,
  date: isoDateSchema.optional(),
  fromAccountName: z.string().trim().max(80).optional(),
  fromAccountId: z.string().uuid().optional(),
  backingAccountId: z.string().uuid().optional(),
  externalRef: z.string().trim().max(120).optional(),
});

export const recordGoalWithdrawalInputSchema = z.object({
  amountCentavos: positiveCentavosSchema,
  date: isoDateSchema.optional(),
  toAccountName: z.string().trim().max(80).optional(),
  toAccountId: z.string().uuid().optional(),
  backingAccountId: z.string().uuid().optional(),
  externalRef: z.string().trim().max(120).optional(),
});

export const createDebtInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  creditor: z.string().trim().max(100).optional(),
  type: z.enum(['paylater', 'personal', 'loan', 'other']).default('personal'),
  totalCentavos: positiveCentavosSchema,
  dueDate: isoDateSchema,
  dueTime: z.string().trim().max(16).optional(),
  remindersEnabled: z.boolean().default(true),
  notes: z.string().trim().max(400).optional(),
  installmentCount: z.number().int().min(1).max(120).optional(),
});

export const recordDebtPaymentInputSchema = z.object({
  amountCentavos: positiveCentavosSchema,
  date: isoDateSchema.optional(),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .optional(),
  channel: z.enum(['GCash', 'Maya', 'Bank', 'Cash', 'Other']).default('GCash'),
  paidFromAccount: z.string().trim().max(80).optional(),
  accountId: z.string().uuid().optional(),
  externalRef: z.string().trim().max(120).optional(),
});

export type CreateAccountInput = z.infer<typeof createAccountInputSchema>;
export type AdjustAccountBalanceInput = z.infer<typeof adjustAccountBalanceInputSchema>;
export type CreateTransactionInput = z.infer<typeof createTransactionInputSchema>;
export type UpdateWeeklyBudgetInput = z.infer<typeof updateWeeklyBudgetInputSchema>;
export type CreateSavingsGoalInput = z.infer<typeof createSavingsGoalInputSchema>;
export type RecordGoalDepositInput = z.infer<typeof recordGoalDepositInputSchema>;
export type RecordGoalWithdrawalInput = z.infer<typeof recordGoalWithdrawalInputSchema>;
export type CreateDebtInput = z.infer<typeof createDebtInputSchema>;
export type RecordDebtPaymentInput = z.infer<typeof recordDebtPaymentInputSchema>;
