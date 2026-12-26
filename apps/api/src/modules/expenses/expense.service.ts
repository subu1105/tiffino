import type {
  CreateExpenseInput,
  DateRange,
  ExpenseBookDayDTO,
  ExpenseDTO,
  ExpensesListQuery,
  ProfitLossDTO,
  ProfitLossPointDTO,
} from '@tiffino/shared';
import type {
  CreateFixedCostInput,
  FixedCostDTO,
  TableReportDTO,
} from '@tiffino/shared';
import {
  daysInMonth,
  enumerateDates,
  formatBusinessDate,
  formatINR,
  todayBusinessDate,
} from '@tiffino/shared';
import type { AuthUser } from '../../middleware/authenticate';
import { CookAttendance } from '../../models/CookAttendance';
import { Expense, type ExpenseDoc } from '../../models/Expense';
import { FixedCost, type FixedCostDoc } from '../../models/FixedCost';
import { Order } from '../../models/Order';
import { ApiError } from '../../utils/ApiError';
import { writeAudit } from '../../utils/audit';

function serialize(e: ExpenseDoc): ExpenseDTO {
  return {
    id: e.id,
    expenseDate: e.expenseDate,
    item: e.item,
    amount: e.amount,
    notes: e.notes ?? '',
    recordedByName: e.recordedByName,
    createdAt: e.createdAt ? e.createdAt.toISOString() : '',
  };
}

export async function addExpense(input: CreateExpenseInput, actor: AuthUser): Promise<ExpenseDTO> {
  const expense = await Expense.create({
    ...input,
    recordedBy: actor.id,
    recordedByName: actor.fullName,
  });
  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'expense.recorded',
    entity: 'payment',
    entityId: expense.id,
    after: { date: expense.expenseDate, item: expense.item, amount: expense.amount },
  });
  return serialize(expense);
}

export async function deleteExpense(id: string, actor: AuthUser): Promise<void> {
  const expense = await Expense.findById(id);
  if (!expense) throw ApiError.notFound('Expense not found');
  await expense.deleteOne();
  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'expense.deleted',
    entity: 'payment',
    entityId: expense.id,
    before: { date: expense.expenseDate, item: expense.item, amount: expense.amount },
  });
}

function rangeFilter(from?: string, to?: string): Record<string, unknown> {
  if (!from && !to) return {};
  return {
    expenseDate: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) },
  };
}

export async function listExpenses(query: ExpensesListQuery): Promise<{
  expenses: ExpenseDTO[];
  total: number;
  totalAmount: number;
}> {
  const filter = rangeFilter(query.from, query.to);
  const [expenses, total, sumAgg] = await Promise.all([
    Expense.find(filter)
      .sort({ expenseDate: -1, createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    Expense.countDocuments(filter),
    Expense.aggregate<{ _id: null; sum: number }>([
      { $match: filter },
      { $group: { _id: null, sum: { $sum: '$amount' } } },
    ]),
  ]);
  return { expenses: expenses.map(serialize), total, totalAmount: sumAgg[0]?.sum ?? 0 };
}

/** The kharcha book: every day in the range with its items and day total. */
export async function expenseBook(range: DateRange): Promise<{
  days: ExpenseBookDayDTO[];
  grandTotal: number;
}> {
  const expenses = await Expense.find(rangeFilter(range.from, range.to)).sort({
    expenseDate: -1,
    createdAt: 1,
  });
  const byDate = new Map<string, ExpenseBookDayDTO>();
  for (const e of expenses) {
    const day = byDate.get(e.expenseDate) ?? { date: e.expenseDate, items: [], total: 0 };
    day.items.push(serialize(e));
    day.total += e.amount;
    byDate.set(e.expenseDate, day);
  }
  const days = [...byDate.values()];
  return { days, grandTotal: days.reduce((s, d) => s + d.total, 0) };
}

/** The expense book as a table report — clients render it to a PDF. */
export async function exportReport(range: DateRange): Promise<TableReportDTO> {
  const expenses = await Expense.find(rangeFilter(range.from, range.to)).sort({
    expenseDate: 1,
    createdAt: 1,
  });
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  return {
    title: 'Expense Book',
    periodLabel: periodLabel(range.from, range.to),
    filename: `tiffino-expenses-${range.from}-to-${range.to}`,
    summary: [
      { label: 'Entries', value: String(expenses.length) },
      { label: 'Total spent', value: formatINR(total) },
    ],
    columns: [
      { label: 'Date' },
      { label: 'Item' },
      { label: 'Amount (₹)', numeric: true },
      { label: 'Notes' },
      { label: 'Recorded by' },
    ],
    rows: expenses.map((e) => [
      formatBusinessDate(e.expenseDate),
      e.item,
      e.amount,
      e.notes ?? '',
      e.recordedByName,
    ]),
    totalRow: ['Total', '', total, '', ''],
  };
}

function periodLabel(from: string, to: string): string {
  return from === to
    ? formatBusinessDate(from)
    : `${formatBusinessDate(from)} – ${formatBusinessDate(to)}`;
}

/** Profit & loss: tiffin revenue (active orders) minus expenses, with a
 *  zero-filled per-day breakdown for the chart/list. */
export async function profitLoss(range: DateRange): Promise<ProfitLossDTO> {
  const fromMonth = range.from.slice(0, 7);
  const toMonth = range.to.slice(0, 7);
  const [revenueAgg, expenseAgg, workedDays, fixedCosts] = await Promise.all([
    Order.aggregate<{ _id: string; revenue: number }>([
      { $match: { orderDate: { $gte: range.from, $lte: range.to }, active: true } },
      { $group: { _id: '$orderDate', revenue: { $sum: '$price' } } },
    ]),
    Expense.aggregate<{ _id: string; expense: number }>([
      { $match: { expenseDate: { $gte: range.from, $lte: range.to } } },
      { $group: { _id: '$expenseDate', expense: { $sum: '$amount' } } },
    ]),
    // Cook's worked/half days count as cost on the day the work happened.
    CookAttendance.find({
      status: { $in: ['worked', 'half-day'] },
      date: { $gte: range.from, $lte: range.to },
    }).select('date dailyRate'),
    // Anything that started on or before the last month in range may apply.
    FixedCost.find({ month: { $lte: toMonth } }).sort({ createdAt: 1 }),
  ]);
  const applicable = fixedCosts.filter((c) =>
    c.recurring ? !c.endMonth || c.endMonth >= fromMonth : c.month >= fromMonth,
  );
  /** Does this cost charge in month `m`? */
  const chargedIn = (c: FixedCostDoc, m: string): boolean =>
    c.recurring ? m >= c.month && (!c.endMonth || m <= c.endMonth) : m === c.month;

  const revenueByDate = new Map(revenueAgg.map((r) => [r._id, r.revenue]));
  const expenseByDate = new Map(expenseAgg.map((e) => [e._id, e.expense]));
  const wageByDate = new Map(workedDays.map((d) => [d.date, d.dailyRate ?? 0]));

  // A monthly cost is spread evenly over its month: each day carries
  // amount ÷ days-in-month. Shares are summed exactly and rounded once per
  // figure, so a full month always adds back up to the monthly amount.
  const shareByCost = new Map<string, number>();
  let fixedExact = 0;
  let kharcha = 0;
  const byDate: ProfitLossPointDTO[] = enumerateDates(range.from, range.to).map((date) => {
    const month = date.slice(0, 7);
    let fixedDay = 0;
    for (const c of applicable) {
      if (!chargedIn(c, month)) continue;
      const share = c.amount / daysInMonth(month);
      fixedDay += share;
      shareByCost.set(c.id, (shareByCost.get(c.id) ?? 0) + share);
    }
    fixedExact += fixedDay;
    const revenue = revenueByDate.get(date) ?? 0;
    const cookWage = wageByDate.get(date) ?? 0;
    const dayKharcha = expenseByDate.get(date) ?? 0;
    kharcha += dayKharcha;
    const fixedCost = Math.round(fixedDay);
    const expense = dayKharcha + cookWage + fixedCost;
    return { date, revenue, expense, cookWage, fixedCost, profit: revenue - expense };
  });

  const revenue = byDate.reduce((s, p) => s + p.revenue, 0);
  const cookWage = byDate.reduce((s, p) => s + p.cookWage, 0);
  const fixedCost = Math.round(fixedExact);
  const expense = kharcha + cookWage + fixedCost;
  return {
    from: range.from,
    to: range.to,
    revenue,
    expense,
    cookWage,
    fixedCost,
    fixedCosts: applicable
      .filter((c) => shareByCost.has(c.id))
      .map((c) => ({ item: c.item, amount: Math.round(shareByCost.get(c.id) ?? 0) })),
    profit: revenue - expense,
    byDate,
  };
}

export function defaultRange(): DateRange {
  const today = todayBusinessDate();
  return { from: today, to: today };
}

/* ---------------- monthly fixed costs ---------------- */

function serializeFixedCost(c: FixedCostDoc): FixedCostDTO {
  return {
    id: c.id,
    item: c.item,
    amount: c.amount,
    month: c.month,
    recurring: c.recurring ?? false,
    endMonth: c.endMonth ?? null,
    notes: c.notes ?? '',
    recordedByName: c.recordedByName,
    createdAt: c.createdAt ? c.createdAt.toISOString() : '',
  };
}

export async function listFixedCosts(): Promise<FixedCostDTO[]> {
  const costs = await FixedCost.find().sort({ month: -1, createdAt: -1 });
  return costs.map(serializeFixedCost);
}

export async function addFixedCost(
  input: CreateFixedCostInput,
  actor: AuthUser,
): Promise<FixedCostDTO> {
  const cost = await FixedCost.create({
    ...input,
    endMonth: null,
    recordedBy: actor.id,
    recordedByName: actor.fullName,
  });
  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'fixed_cost.added',
    entity: 'payment',
    entityId: cost.id,
    after: { item: cost.item, amount: cost.amount, month: cost.month, recurring: cost.recurring },
  });
  return serializeFixedCost(cost);
}

/** Stop a recurring cost: `endMonth` becomes the last month it is charged. */
export async function stopFixedCost(
  id: string,
  endMonth: string,
  actor: AuthUser,
): Promise<FixedCostDTO> {
  const cost = await FixedCost.findById(id);
  if (!cost) throw ApiError.notFound('Fixed cost not found');
  if (!cost.recurring) throw ApiError.badRequest('Only a monthly-repeating cost can be stopped');
  if (endMonth < cost.month) {
    throw ApiError.badRequest('It cannot stop before the month it started');
  }
  cost.endMonth = endMonth;
  await cost.save();
  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'fixed_cost.stopped',
    entity: 'payment',
    entityId: cost.id,
    after: { item: cost.item, endMonth },
  });
  return serializeFixedCost(cost);
}

export async function deleteFixedCost(id: string, actor: AuthUser): Promise<void> {
  const cost = await FixedCost.findById(id);
  if (!cost) throw ApiError.notFound('Fixed cost not found');
  await cost.deleteOne();
  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'fixed_cost.deleted',
    entity: 'payment',
    entityId: cost.id,
    before: { item: cost.item, amount: cost.amount, month: cost.month },
  });
}
