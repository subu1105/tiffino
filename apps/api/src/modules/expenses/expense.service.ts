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
  ExpenseBudgetDTO,
  ExpenseBudgetsDTO,
  ExpenseCategory,
  ExpenseCatalogItemDTO,
  ExpenseInsightsDTO,
  ExpenseItemDetailDTO,
  ExpenseItemSummaryDTO,
  ExpenseItemsDTO,
  SaveExpenseItemInput,
  ExpenseUnit,
  FixedCostDTO,
  SpendBucketDTO,
  SpendBucketKey,
  TableReportDTO,
  TopExpenseItemDTO,
} from '@tiffino/shared';
import {
  addDays,
  expenseItemKey,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  FOOD_COST_CATEGORIES,
  budgetStatus,
  changePercent,
  daysInMonth,
  enumerateDates,
  expenseRate,
  formatBusinessDate,
  formatBusinessMonth,
  formatExpenseQuantity,
  formatINR,
  guessExpenseCategory,
  percentOf,
  previousRange,
  todayBusinessDate,
} from '@tiffino/shared';
import type { AuthUser } from '../../middleware/authenticate';
import { CookAttendance } from '../../models/CookAttendance';
import { Expense, type ExpenseDoc } from '../../models/Expense';
import { ExpenseBudget } from '../../models/ExpenseBudget';
import { ExpenseItem } from '../../models/ExpenseItem';
import { FixedCost, type FixedCostDoc } from '../../models/FixedCost';
import { Order } from '../../models/Order';
import { ApiError } from '../../utils/ApiError';
import { writeAudit } from '../../utils/audit';

/** Entries from before categories existed carry none: guess it from the item. */
function categoryOf(e: { category?: string | null; item: string }): ExpenseCategory {
  return (e.category as ExpenseCategory | null | undefined) ?? guessExpenseCategory(e.item);
}

function serialize(e: ExpenseDoc): ExpenseDTO {
  return {
    id: e.id,
    expenseDate: e.expenseDate,
    item: e.item,
    amount: e.amount,
    category: categoryOf(e),
    quantity: e.quantity ?? null,
    unit: e.quantity ? ((e.unit as ExpenseUnit | null | undefined) ?? null) : null,
    notes: e.notes ?? '',
    recordedByName: e.recordedByName,
    createdAt: e.createdAt ? e.createdAt.toISOString() : '',
  };
}

export async function addExpense(input: CreateExpenseInput, actor: AuthUser): Promise<ExpenseDTO> {
  const expense = await Expense.create({
    ...input,
    category: input.category ?? guessExpenseCategory(input.item),
    quantity: input.quantity ?? null,
    unit: input.unit ?? null,
    recordedBy: actor.id,
    recordedByName: actor.fullName,
  });
  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'expense.recorded',
    entity: 'payment',
    entityId: expense.id,
    after: {
      date: expense.expenseDate,
      item: expense.item,
      amount: expense.amount,
      category: expense.category,
    },
  });
  return serialize(expense);
}

/** Move an expense to another category (fixing a wrong guess or a mis-tap). */
export async function updateExpenseCategory(
  id: string,
  category: ExpenseCategory,
  actor: AuthUser,
): Promise<ExpenseDTO> {
  const expense = await Expense.findById(id);
  if (!expense) throw ApiError.notFound('Expense not found');
  const before = categoryOf(expense);
  expense.category = category;
  await expense.save();
  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'expense.category_changed',
    entity: 'payment',
    entityId: expense.id,
    before: { category: before },
    after: { category },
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
      { label: 'Category' },
      { label: 'Qty & rate' },
      { label: 'Amount (₹)', numeric: true },
      { label: 'Notes' },
      { label: 'Recorded by' },
    ],
    rows: expenses.map((e) => [
      formatBusinessDate(e.expenseDate),
      e.item,
      EXPENSE_CATEGORY_LABELS[categoryOf(e)],
      formatExpenseQuantity({
        amount: e.amount,
        quantity: e.quantity,
        unit: e.unit as ExpenseUnit | null | undefined,
      }),
      e.amount,
      e.notes ?? '',
      e.recordedByName,
    ]),
    totalRow: ['Total', '', '', '', total, '', ''],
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

/* ---------------- where the money went ---------------- */

interface LeanExpense {
  item: string;
  amount: number;
  category?: string | null;
  quantity?: number | null;
  unit?: string | null;
}

function leanExpenses(range: DateRange): Promise<LeanExpense[]> {
  return Expense.find(rangeFilter(range.from, range.to))
    .select('item amount category quantity unit')
    .lean<LeanExpense[]>();
}

async function platesSold(range: DateRange): Promise<number> {
  const agg = await Order.aggregate<{ _id: null; plates: number }>([
    { $match: { orderDate: { $gte: range.from, $lte: range.to }, active: true } },
    { $group: { _id: null, plates: { $sum: { $ifNull: ['$quantity', 1] } } } },
  ]);
  return agg[0]?.plates ?? 0;
}

function sumByCategory(expenses: LeanExpense[]): Map<ExpenseCategory, { amount: number; count: number }> {
  const out = new Map<ExpenseCategory, { amount: number; count: number }>();
  for (const e of expenses) {
    const key = categoryOf(e);
    const row = out.get(key) ?? { amount: 0, count: 0 };
    row.amount += e.amount;
    row.count += 1;
    out.set(key, row);
  }
  return out;
}

interface ItemGroup {
  item: string;
  amount: number;
  count: number;
  /** Each spelling of the name and how often it was used. */
  names: Map<string, number>;
  byCategory: Map<ExpenseCategory, number>;
  /** Per unit: money and quantity of the entries that recorded a quantity. */
  byUnit: Map<ExpenseUnit, { amount: number; quantity: number }>;
}

function groupItems(expenses: LeanExpense[]): Map<string, ItemGroup> {
  const groups = new Map<string, ItemGroup>();
  for (const e of expenses) {
    const key = expenseItemKey(e.item);
    const g = groups.get(key) ?? {
      item: e.item.trim(),
      amount: 0,
      count: 0,
      names: new Map<string, number>(),
      byCategory: new Map(),
      byUnit: new Map(),
    };
    g.amount += e.amount;
    g.count += 1;
    // Show the spelling used most often ("Tamatar" over a stray "tamatar").
    const name = e.item.trim();
    g.names.set(name, (g.names.get(name) ?? 0) + 1);
    g.item = [...g.names.entries()].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1),
    )[0]![0];
    const category = categoryOf(e);
    g.byCategory.set(category, (g.byCategory.get(category) ?? 0) + e.amount);
    if (e.quantity && e.quantity > 0 && e.unit) {
      const unit = e.unit as ExpenseUnit;
      const u = g.byUnit.get(unit) ?? { amount: 0, quantity: 0 };
      u.amount += e.amount;
      u.quantity += e.quantity;
      g.byUnit.set(unit, u);
    }
    groups.set(key, g);
  }
  return groups;
}

/** The key with the largest value. */
function largest<K>(map: Map<K, number>): K | null {
  let best: K | null = null;
  let bestValue = -Infinity;
  for (const [k, v] of map) {
    if (v > bestValue) {
      best = k;
      bestValue = v;
    }
  }
  return best;
}

function perPlate(amount: number, plates: number): number | null {
  return plates > 0 ? Math.round((amount / plates) * 10) / 10 : null;
}

/** Every item of `expenses`, costliest first, each compared with `prevExpenses`. */
function summariseItems(
  expenses: LeanExpense[],
  prevExpenses: LeanExpense[],
): ExpenseItemSummaryDTO[] {
  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const prevGroups = groupItems(prevExpenses);
  return [...groupItems(expenses).entries()]
    .sort((a, b) => b[1].amount - a[1].amount)
    .map(([key, g]) => {
      const unit = largest(new Map([...g.byUnit].map(([u, v]) => [u, v.amount])));
      const now = unit ? g.byUnit.get(unit) : undefined;
      const prev = prevGroups.get(key);
      const before = unit ? prev?.byUnit.get(unit) : undefined;
      const rate = now ? expenseRate(now.amount, now.quantity) : null;
      const previousRate = before ? expenseRate(before.amount, before.quantity) : null;
      const previousAmount = prev?.amount ?? 0;
      return {
        item: g.item,
        category: largest(g.byCategory) ?? 'other',
        amount: g.amount,
        count: g.count,
        quantity: now ? Math.round(now.quantity * 1000) / 1000 : null,
        unit,
        rate,
        previousRate,
        rateChangePercent:
          rate !== null && previousRate !== null ? changePercent(rate, previousRate) : null,
        sharePercent: percentOf(g.amount, total),
        previousAmount,
        changePercent: changePercent(g.amount, previousAmount),
      };
    });
}

/** The "All items" list: every item bought in the range, costliest first. */
export async function expenseItems(range: DateRange): Promise<ExpenseItemsDTO> {
  const previous = previousRange(range);
  const [expenses, prevExpenses] = await Promise.all([
    leanExpenses(range),
    leanExpenses(previous),
  ]);
  return {
    from: range.from,
    to: range.to,
    previousFrom: previous.from,
    previousTo: previous.to,
    total: expenses.reduce((s, e) => s + e.amount, 0),
    items: summariseItems(expenses, prevExpenses),
  };
}

/** One item's account: spend, quantity, rate, share and every purchase. */
export async function expenseItemDetail(
  item: string,
  range: DateRange,
): Promise<ExpenseItemDetailDTO> {
  const key = expenseItemKey(item);
  const previous = previousRange(range);
  const [docs, expenses, prevExpenses] = await Promise.all([
    Expense.find(rangeFilter(range.from, range.to)).sort({ expenseDate: -1, createdAt: -1 }),
    leanExpenses(range),
    leanExpenses(previous),
  ]);
  const purchases = docs.filter((d) => expenseItemKey(d.item) === key).map(serialize);
  // Compare against the previous period even when nothing was bought now.
  const summary = summariseItems(expenses, prevExpenses).find(
    (row) => expenseItemKey(row.item) === key,
  );
  const prevOnly = summariseItems(prevExpenses, []).find(
    (row) => expenseItemKey(row.item) === key,
  );
  const base: ExpenseItemSummaryDTO = summary ?? {
    item: prevOnly?.item ?? item.trim(),
    category: prevOnly?.category ?? guessExpenseCategory(item),
    amount: 0,
    count: 0,
    quantity: null,
    unit: prevOnly?.unit ?? null,
    rate: null,
    previousRate: prevOnly?.rate ?? null,
    rateChangePercent: null,
    sharePercent: null,
    previousAmount: prevOnly?.amount ?? 0,
    changePercent: null,
  };
  return {
    ...base,
    from: range.from,
    to: range.to,
    previousFrom: previous.from,
    previousTo: previous.to,
    purchases,
  };
}

/* ---------------- item list ---------------- */

/** Saved items plus everything bought in the last six months, most-bought first. */
export async function expenseCatalog(): Promise<ExpenseCatalogItemDTO[]> {
  const today = todayBusinessDate();
  const [saved, recent] = await Promise.all([
    ExpenseItem.find().sort({ name: 1 }).limit(500),
    leanExpenses({ from: addDays(today, -180), to: today }),
  ]);
  const groups = groupItems(recent);
  const out: ExpenseCatalogItemDTO[] = saved.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category as ExpenseCategory,
    unit: (s.unit as ExpenseUnit | null | undefined) ?? null,
    saved: true,
    timesBought: groups.get(s.key)?.count ?? 0,
  }));
  const savedKeys = new Set(saved.map((s) => s.key));
  for (const [key, g] of groups) {
    if (savedKeys.has(key)) continue;
    out.push({
      id: null,
      name: g.item,
      category: largest(g.byCategory) ?? 'other',
      unit: largest(new Map([...g.byUnit].map(([u, v]) => [u, v.amount]))),
      saved: false,
      timesBought: g.count,
    });
  }
  return out
    .sort((a, b) => b.timesBought - a.timesBought || a.name.localeCompare(b.name))
    .slice(0, 500);
}

/** Add an item to the list; saving the same name again updates it. */
export async function saveExpenseItem(
  input: SaveExpenseItemInput,
  actor: AuthUser,
): Promise<ExpenseCatalogItemDTO> {
  const key = expenseItemKey(input.name);
  const doc = await ExpenseItem.findOneAndUpdate(
    { key },
    {
      $set: { name: input.name, category: input.category, unit: input.unit },
      $setOnInsert: { createdBy: actor.id, createdByName: actor.fullName },
    },
    { upsert: true, new: true },
  );
  return {
    id: doc.id,
    name: doc.name,
    category: doc.category as ExpenseCategory,
    unit: (doc.unit as ExpenseUnit | null | undefined) ?? null,
    saved: true,
    timesBought: 0,
  };
}

export async function deleteExpenseItem(id: string): Promise<void> {
  const doc = await ExpenseItem.findByIdAndDelete(id);
  if (!doc) throw ApiError.notFound('Item not found');
}

/** Category-wise spend, biggest items, rate changes and cost per plate for a
 *  range, each compared with the period before it. */
export async function expenseInsights(range: DateRange): Promise<ExpenseInsightsDTO> {
  const previous = previousRange(range);
  const [pnl, prevPnl, expenses, prevExpenses, plates, previousPlates] = await Promise.all([
    profitLoss(range),
    profitLoss(previous),
    leanExpenses(range),
    leanExpenses(previous),
    platesSold(range),
    platesSold(previous),
  ]);

  const byCategory = sumByCategory(expenses);
  const prevByCategory = sumByCategory(prevExpenses);
  const totalCost = pnl.expense;

  const bucket = (
    key: SpendBucketKey,
    label: string,
    amount: number,
    count: number,
    previousAmount: number,
  ): SpendBucketDTO => ({
    key,
    label,
    amount,
    count,
    previousAmount,
    sharePercent: percentOf(amount, totalCost),
    revenuePercent: percentOf(amount, pnl.revenue),
    changePercent: changePercent(amount, previousAmount),
  });

  const buckets: SpendBucketDTO[] = [
    ...EXPENSE_CATEGORIES.map((c) =>
      bucket(
        c,
        EXPENSE_CATEGORY_LABELS[c],
        byCategory.get(c)?.amount ?? 0,
        byCategory.get(c)?.count ?? 0,
        prevByCategory.get(c)?.amount ?? 0,
      ),
    ),
    bucket('cook', 'Cook wage', pnl.cookWage, 0, prevPnl.cookWage),
    bucket('fixed', 'Fixed costs (rent…)', pnl.fixedCost, 0, prevPnl.fixedCost),
  ]
    .filter((b) => b.amount > 0 || b.previousAmount > 0)
    .sort((a, b) => b.amount - a.amount);

  const topItems: TopExpenseItemDTO[] = summariseItems(expenses, prevExpenses)
    .slice(0, 10)
    .map(({ sharePercent: _s, previousAmount: _p, changePercent: _c, ...top }) => top);

  const foodCost = FOOD_COST_CATEGORIES.reduce((s, c) => s + (byCategory.get(c)?.amount ?? 0), 0);

  return {
    from: range.from,
    to: range.to,
    previousFrom: previous.from,
    previousTo: previous.to,
    revenue: pnl.revenue,
    totalCost,
    previousTotalCost: prevPnl.expense,
    changePercent: changePercent(totalCost, prevPnl.expense),
    plates,
    previousPlates,
    costPerPlate: perPlate(totalCost, plates),
    previousCostPerPlate: perPlate(prevPnl.expense, previousPlates),
    revenuePerPlate: perPlate(pnl.revenue, plates),
    foodCost,
    foodCostPercent: percentOf(foodCost, pnl.revenue),
    foodCostPerPlate: perPlate(foodCost, plates),
    buckets,
    topItems,
  };
}

/* ---------------- category budgets ---------------- */

/** Each category's monthly budget against what was spent in `month`. */
export async function expenseBudgets(
  month: string = todayBusinessDate().slice(0, 7),
): Promise<ExpenseBudgetsDTO> {
  const today = todayBusinessDate();
  const days = daysInMonth(month);
  const range: DateRange = { from: `${month}-01`, to: `${month}-${String(days).padStart(2, '0')}` };
  const [budgetDocs, expenses] = await Promise.all([ExpenseBudget.find(), leanExpenses(range)]);
  const budgetBy = new Map(budgetDocs.map((b) => [b.category as ExpenseCategory, b.amount]));
  const spentBy = sumByCategory(expenses);
  // Pace only means something while the month is still running.
  const elapsed = today.slice(0, 7) === month ? Number(today.slice(8)) : null;

  const budgets: ExpenseBudgetDTO[] = EXPENSE_CATEGORIES.map((category) => {
    const budget = budgetBy.get(category) ?? null;
    const spent = spentBy.get(category)?.amount ?? 0;
    return {
      category,
      budget,
      spent,
      percent: budget === null ? null : percentOf(spent, budget),
      status: budgetStatus(spent, budget),
      projected: elapsed === null ? null : Math.round((spent / elapsed) * days),
    };
  });
  const withBudget = budgets.filter((b) => b.budget !== null);
  return {
    month,
    budgets,
    totalBudget: withBudget.reduce((s, b) => s + (b.budget ?? 0), 0),
    totalSpent: withBudget.reduce((s, b) => s + b.spent, 0),
  };
}

/** Set (or with amount 0, remove) the monthly budget of one category. */
export async function setExpenseBudget(
  category: ExpenseCategory,
  amount: number,
  actor: AuthUser,
): Promise<ExpenseBudgetsDTO> {
  const existing = await ExpenseBudget.findOne({ category });
  if (amount === 0) {
    await ExpenseBudget.deleteOne({ category });
  } else {
    await ExpenseBudget.findOneAndUpdate(
      { category },
      { amount, updatedBy: actor.id, updatedByName: actor.fullName },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }
  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: amount === 0 ? 'expense_budget.removed' : 'expense_budget.set',
    entity: 'payment',
    before: { category, amount: existing?.amount ?? null },
    after: { category, amount: amount === 0 ? null : amount },
    meta: { month: formatBusinessMonth(todayBusinessDate().slice(0, 7)) },
  });
  return expenseBudgets();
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
