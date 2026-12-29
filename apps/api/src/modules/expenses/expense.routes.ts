import { Router, type Request, type Response } from 'express';
import {
  createExpenseSchema,
  expenseBudgetParamsSchema,
  expenseBudgetsQuerySchema,
  expenseItemDetailQuerySchema,
  saveExpenseItemSchema,
  expenseRangeQuerySchema,
  expensesListQuerySchema,
  idParamsSchema,
  createFixedCostSchema,
  profitLossQuerySchema,
  setExpenseBudgetSchema,
  stopFixedCostSchema,
  updateExpenseCategorySchema,
  rangeForFilter,
  type ExpenseCategory,
  type DateRange,
} from '@tiffino/shared';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/requirePermission';
import { getQuery, validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { buildMeta, created, ok } from '../../utils/respond';
import * as expenseService from './expense.service';

export const expenseRouter = Router();

expenseRouter.use(authenticate);

expenseRouter.post(
  '/',
  requirePermission('expenses.record'),
  validate({ body: createExpenseSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    created(res, await expenseService.addExpense(req.body, req.user!));
  }),
);

expenseRouter.get(
  '/',
  requirePermission('expenses.view'),
  validate({ query: expensesListQuerySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const query = getQuery(req, expensesListQuerySchema);
    const { expenses, total, totalAmount } = await expenseService.listExpenses(query);
    ok(res, { expenses, totalAmount }, buildMeta(query.page, query.limit, total));
  }),
);

/** The kharcha book: date-grouped items with day totals. */
expenseRouter.get(
  '/book',
  requirePermission('expenses.view'),
  validate({ query: expenseRangeQuerySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const range = getQuery(req, expenseRangeQuerySchema);
    ok(res, await expenseService.expenseBook(range));
  }),
);

expenseRouter.get(
  '/export',
  requirePermission('expenses.view'),
  validate({ query: expenseRangeQuerySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    ok(res, await expenseService.exportReport(getQuery(req, expenseRangeQuerySchema)));
  }),
);

/** Revenue vs expense: today / yesterday / this-week / this-month or custom range. */
expenseRouter.get(
  '/profit-loss',
  requirePermission('expenses.view'),
  validate({ query: profitLossQuerySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const query = getQuery(req, profitLossQuerySchema);
    const range: DateRange = query.filter
      ? rangeForFilter(query.filter)
      : { from: query.from!, to: query.to! };
    ok(res, await expenseService.profitLoss(range));
  }),
);

/** Where the money went: category-wise spend, top items, rate changes and
 *  cost per plate, each compared with the period before. */
expenseRouter.get(
  '/insights',
  requirePermission('expenses.view'),
  validate({ query: profitLossQuerySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const query = getQuery(req, profitLossQuerySchema);
    const range: DateRange = query.filter
      ? rangeForFilter(query.filter)
      : { from: query.from!, to: query.to! };
    ok(res, await expenseService.expenseInsights(range));
  }),
);

/** Every item bought in the range, costliest first. */
expenseRouter.get(
  '/items',
  requirePermission('expenses.view'),
  validate({ query: profitLossQuerySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const query = getQuery(req, profitLossQuerySchema);
    const range: DateRange = query.filter
      ? rangeForFilter(query.filter)
      : { from: query.from!, to: query.to! };
    ok(res, await expenseService.expenseItems(range));
  }),
);

/** One item's account: spend, rate, share and every purchase. */
expenseRouter.get(
  '/items/detail',
  requirePermission('expenses.view'),
  validate({ query: expenseItemDetailQuerySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const query = getQuery(req, expenseItemDetailQuerySchema);
    const range: DateRange = query.filter
      ? rangeForFilter(query.filter)
      : { from: query.from!, to: query.to! };
    ok(res, await expenseService.expenseItemDetail(query.item, range));
  }),
);

/* The item list that fills the add-expense form. */
expenseRouter.get(
  '/catalog',
  requirePermission('expenses.view'),
  asyncHandler(async (_req: Request, res: Response) => {
    ok(res, await expenseService.expenseCatalog());
  }),
);

expenseRouter.post(
  '/catalog',
  requirePermission('expenses.record'),
  validate({ body: saveExpenseItemSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    created(res, await expenseService.saveExpenseItem(req.body, req.user!));
  }),
);

expenseRouter.delete(
  '/catalog/:id',
  requirePermission('expenses.record'),
  validate({ params: idParamsSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    await expenseService.deleteExpenseItem(req.params.id as string);
    ok(res, { message: 'Item removed from the list' });
  }),
);

/* Monthly budget per expense category, with this month's spend against it. */
expenseRouter.get(
  '/budgets',
  requirePermission('expenses.view'),
  validate({ query: expenseBudgetsQuerySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    ok(res, await expenseService.expenseBudgets(getQuery(req, expenseBudgetsQuerySchema).month));
  }),
);

expenseRouter.put(
  '/budgets/:category',
  requirePermission('expenses.record'),
  validate({ params: expenseBudgetParamsSchema, body: setExpenseBudgetSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    ok(
      res,
      await expenseService.setExpenseBudget(
        req.params.category as ExpenseCategory,
        req.body.amount,
        req.user!,
      ),
    );
  }),
);

/* Monthly fixed costs (room rent, gas cylinder…) — pro-rated per day in P&L. */
expenseRouter.get(
  '/fixed-costs',
  requirePermission('expenses.view'),
  asyncHandler(async (_req: Request, res: Response) => {
    ok(res, await expenseService.listFixedCosts());
  }),
);

expenseRouter.post(
  '/fixed-costs',
  requirePermission('expenses.record'),
  validate({ body: createFixedCostSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    created(res, await expenseService.addFixedCost(req.body, req.user!));
  }),
);

expenseRouter.patch(
  '/fixed-costs/:id/stop',
  requirePermission('expenses.record'),
  validate({ params: idParamsSchema, body: stopFixedCostSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    ok(res, await expenseService.stopFixedCost(req.params.id as string, req.body.endMonth, req.user!));
  }),
);

expenseRouter.delete(
  '/fixed-costs/:id',
  requirePermission('expenses.record'),
  validate({ params: idParamsSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    await expenseService.deleteFixedCost(req.params.id as string, req.user!);
    ok(res, { message: 'Fixed cost deleted' });
  }),
);

expenseRouter.patch(
  '/:id/category',
  requirePermission('expenses.record'),
  validate({ params: idParamsSchema, body: updateExpenseCategorySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    ok(
      res,
      await expenseService.updateExpenseCategory(
        req.params.id as string,
        req.body.category,
        req.user!,
      ),
    );
  }),
);

expenseRouter.delete(
  '/:id',
  requirePermission('expenses.record'),
  validate({ params: idParamsSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    await expenseService.deleteExpense(req.params.id as string, req.user!);
    ok(res, { message: 'Expense deleted' });
  }),
);
