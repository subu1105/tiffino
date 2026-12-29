import { z } from 'zod';
import { DASHBOARD_FILTERS } from '../constants';
import { EXPENSE_CATEGORIES, EXPENSE_UNITS } from '../expensecat';
import { businessDateSchema, paginationQuerySchema } from './common';

export const createExpenseSchema = z
  .object({
    expenseDate: businessDateSchema,
    item: z.string().trim().min(1, 'What was the expense for?').max(80),
    amount: z.number().int().min(1).max(1000000),
    notes: z.string().trim().max(300).default(''),
    /** Left out by older clients — the server then guesses it from the item. */
    category: z.enum(EXPENSE_CATEGORIES).optional(),
    /** Optional "how much was bought": 20 + 'kg'. Rate = amount ÷ quantity. */
    quantity: z.number().positive('Quantity must be more than 0').max(100000).optional(),
    unit: z.enum(EXPENSE_UNITS).optional(),
  })
  .strict()
  .refine((v) => (v.quantity === undefined) === (v.unit === undefined), {
    message: 'Give both a quantity and its unit',
    path: ['quantity'],
  });
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const updateExpenseCategorySchema = z
  .object({ category: z.enum(EXPENSE_CATEGORIES) })
  .strict();
export type UpdateExpenseCategoryInput = z.infer<typeof updateExpenseCategorySchema>;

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

/** Monthly budget for one expense category; amount 0 removes the budget. */
export const setExpenseBudgetSchema = z
  .object({ amount: z.number().int().min(0).max(10000000) })
  .strict();
export type SetExpenseBudgetInput = z.infer<typeof setExpenseBudgetSchema>;

export const expenseBudgetParamsSchema = z.object({ category: z.enum(EXPENSE_CATEGORIES) });

export const expenseBudgetsQuerySchema = z.object({ month: businessMonthSchema.optional() });
export type ExpenseBudgetsQuery = z.infer<typeof expenseBudgetsQuerySchema>;

/** One item's account: the item name plus a filter or a from+to range. */
export const expenseItemDetailQuerySchema = z
  .object({
    item: z.string().trim().min(1).max(80),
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
export type ExpenseItemDetailQuery = z.infer<typeof expenseItemDetailQuerySchema>;

/** Add an item to the item list (or change its category / unit). */
export const saveExpenseItemSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the item a name').max(80),
    category: z.enum(EXPENSE_CATEGORIES),
    unit: z.enum(EXPENSE_UNITS).nullable().default(null),
  })
  .strict();
export type SaveExpenseItemInput = z.infer<typeof saveExpenseItemSchema>;
