import { daysInMonth, formatBusinessMonth } from './dates';
import type { FixedCostDTO, ProfitLossDTO } from './types';

/** `part` as a percentage of `whole`, one decimal; null when there is no whole. */
export function percentOf(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

/** "23.4%" — or "—" when it cannot be worked out (no revenue). */
export function formatPercent(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}

export interface ProfitLossShareRow {
  key: 'kharcha' | 'cook' | 'fixed' | 'profit';
  label: string;
  amount: number;
  /** Share of revenue; null when revenue is 0. Negative for a loss. */
  percent: number | null;
}

/** Where each rupee of revenue went: daily kharcha, cook, fixed costs, and
 *  what is left (profit, or a negative loss). */
export function profitLossBreakdown(pnl: ProfitLossDTO): ProfitLossShareRow[] {
  const kharcha = pnl.expense - pnl.cookWage - pnl.fixedCost;
  const row = (
    key: ProfitLossShareRow['key'],
    label: string,
    amount: number,
  ): ProfitLossShareRow => ({ key, label, amount, percent: percentOf(amount, pnl.revenue) });
  return [
    row('kharcha', 'Daily expenses', kharcha),
    row('cook', 'Cook wage', pnl.cookWage),
    row('fixed', 'Fixed costs (rent, gas…)', pnl.fixedCost),
    row('profit', pnl.profit >= 0 ? 'Profit' : 'Loss', pnl.profit),
  ];
}

/** "Dec 2026" · "Every month from Dec 2026" · "Dec 2026 – Feb 2027". */
export function fixedCostPeriodLabel(cost: FixedCostDTO): string {
  if (!cost.recurring) return formatBusinessMonth(cost.month);
  if (!cost.endMonth) return `Every month from ${formatBusinessMonth(cost.month)}`;
  if (cost.endMonth === cost.month) return formatBusinessMonth(cost.month);
  return `${formatBusinessMonth(cost.month)} – ${formatBusinessMonth(cost.endMonth)}`;
}

/** Is this cost charged in month `month` ('YYYY-MM')? */
export function fixedCostChargedIn(cost: FixedCostDTO, month: string): boolean {
  return cost.recurring
    ? month >= cost.month && (!cost.endMonth || month <= cost.endMonth)
    : month === cost.month;
}

/** One day's share of a monthly amount in `month`, rounded to a rupee. */
export function perDayShare(amount: number, month: string): number {
  return Math.round(amount / daysInMonth(month));
}
