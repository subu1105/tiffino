import {
  addMonths,
  daysInMonth,
  formatBusinessDate,
  rangeForFilter,
  todayBusinessDate,
  type DateRange,
} from '@tiffino/shared';

export type ExpenseRangeKey = 'this-week' | 'this-month' | 'last-month' | 'custom';

export function lastMonthRange(): DateRange {
  const month = addMonths(todayBusinessDate().slice(0, 7), -1);
  return { from: `${month}-01`, to: `${month}-${String(daysInMonth(month)).padStart(2, '0')}` };
}

export function resolveExpenseRange(key: ExpenseRangeKey, custom: DateRange | null): DateRange {
  if (key === 'custom' && custom) return custom;
  if (key === 'last-month') return lastMonthRange();
  return rangeForFilter(key === 'this-week' ? 'this-week' : 'this-month');
}

/** "1 Nov – 29 Nov" without the weekday and year, for the "vs" captions. */
export function shortRange(from: string, to: string): string {
  const short = (d: string) => formatBusinessDate(d).split(', ')[1]?.replace(/ \d{4}$/, '') ?? d;
  return from === to ? short(from) : `${short(from)} – ${short(to)}`;
}
