import { z } from 'zod';
import { DASHBOARD_FILTERS } from '../constants';
import { businessDateSchema, paginationQuerySchema } from './common';

export const createExpenseSchema = z
  .object({
    expenseDate: businessDateSchema,
    item: z.string().trim().min(1, 'What was the expense for?').max(80),
    amount: z.number().int().min(1).max(1000000),
    notes: z.string().trim().max(300).default(''),
  })
  .strict();
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const expensesListQuerySchema = paginationQuerySchema.extend({
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
});
export type ExpensesListQuery = z.infer<typeof expensesListQuerySchema>;

/** Date-grouped expense book + PDF export share this range query. */
export const expenseRangeQuerySchema = z
  .object({
    from: businessDateSchema,
    to: businessDateSchema,
  })
  .refine((v) => v.from <= v.to, { message: 'from must be on or before to', path: ['from'] });
export type ExpenseRangeQuery = z.infer<typeof expenseRangeQuerySchema>;

export const profitLossQuerySchema = z
  .object({
    filter: z.enum(DASHBOARD_FILTERS).optional(),
    from: businessDateSchema.optional(),
    to: businessDateSchema.optional(),
  })
  .refine((v) => Boolean(v.filter) || (Boolean(v.from) && Boolean(v.to)), {
    message: 'Provide either filter or from+to',
    path: ['filter'],
  })
  .refine((v) => !(v.from && v.to) || v.from <= v.to, {
    message: 'from must be on or before to',
    path: ['from'],
  });
export type ProfitLossQuery = z.infer<typeof profitLossQuerySchema>;

/** 'YYYY-MM' (Asia/Kolkata business month). */
export const businessMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

/** A monthly fixed cost (room rent, a gas cylinder…). Profit & loss spreads it
 *  evenly over the days of its month. `recurring` repeats it every month from
 *  `month` onward until it is stopped. */
export const createFixedCostSchema = z
  .object({
    item: z.string().trim().min(1, 'What is this cost for?').max(80),
    amount: z.number().int().min(1).max(10000000),
    month: businessMonthSchema,
    recurring: z.boolean().default(false),
    notes: z.string().trim().max(300).default(''),
  })
  .strict();
export type CreateFixedCostInput = z.infer<typeof createFixedCostSchema>;

/** Stop a recurring cost: `endMonth` is the LAST month it is charged. */
export const stopFixedCostSchema = z.object({ endMonth: businessMonthSchema }).strict();
export type StopFixedCostInput = z.infer<typeof stopFixedCostSchema>;
