/**
 * Business-date helpers for an India-only business.
 *
 * All business dates (orderDate, paymentDate, joiningDate) are plain
 * 'YYYY-MM-DD' strings computed in Asia/Kolkata. They sort and range-compare
 * lexicographically, which keeps MongoDB queries ($gte/$lte) correct and
 * avoids every UTC off-by-one bug. System timestamps remain UTC Dates.
 */
import type { DashboardFilter } from './constants';

export const BUSINESS_TIMEZONE = 'Asia/Kolkata';

const istFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const BUSINESS_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The 'YYYY-MM-DD' business date for an instant, resolved in Asia/Kolkata. */
export function toBusinessDate(instant: Date = new Date()): string {
  return istFormatter.format(instant); // en-CA yields YYYY-MM-DD
}

export function todayBusinessDate(): string {
  return toBusinessDate(new Date());
}

export function isValidBusinessDate(value: string): boolean {
  if (!BUSINESS_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= daysInMonth;
}

/** Anchor a business date at UTC noon so day arithmetic can never cross a date line. */
function atNoonUtc(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

function fromNoonUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = atNoonUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromNoonUtc(d);
}

/** 1 = Monday … 7 = Sunday for a business date. */
export function isoWeekday(date: string): number {
  const day = atNoonUtc(date).getUTCDay();
  return day === 0 ? 7 : day;
}

export interface DateRange {
  from: string;
  to: string;
}

/** Inclusive date range for a dashboard filter, resolved in Asia/Kolkata.
 *  Weeks run Monday–Sunday; month ranges are calendar months. */
export function rangeForFilter(filter: DashboardFilter, now: Date = new Date()): DateRange {
  const today = toBusinessDate(now);
  switch (filter) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case 'this-week': {
      const monday = addDays(today, -(isoWeekday(today) - 1));
      return { from: monday, to: today };
    }
    case 'this-month': {
      return { from: `${today.slice(0, 7)}-01`, to: today };
    }
  }
}

/** Every business date from `from` to `to` inclusive (guard: capped at 400 days). */
export function enumerateDates(from: string, to: string): string[] {
  const out: string[] = [];
  let cursor = from;
  while (cursor <= to && out.length < 400) {
    out.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return out;
}

/** 'Mon, 17 Nov 2026' style label for UI headers. */
export function formatBusinessDate(date: string): string {
  return atNoonUtc(date).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

interface OrderPricing {
  quantity?: number;
  unitPrice: number;
  specialQuantity?: number;
  specialUnitPrice?: number;
  items?: readonly { kind: 'thali' | 'extra'; name: string; quantity: number; unitPrice: number }[];
}

/** Of an order's tiffins, how many are billed at another rate (special thalis
 *  plus the custom thali lines). Never more than the order's quantity. */
export function orderOtherRateThalis(order: OrderPricing): number {
  const lines = (order.items ?? []).filter((i) => i.kind === 'thali');
  return (order.specialQuantity ?? 0) + lines.reduce((s, i) => s + i.quantity, 0);
}

/** THE order total: usual-rate tiffins + special thalis + custom lines. */
export function orderLineTotal(order: OrderPricing): number {
  const quantity = order.quantity ?? 1;
  const special = order.specialQuantity ?? 0;
  const regular = Math.max(0, quantity - orderOtherRateThalis(order));
  return (
    order.unitPrice * regular +
    (order.specialUnitPrice ?? 0) * special +
    (order.items ?? []).reduce((s, i) => s + i.quantity * i.unitPrice, 0)
  );
}

/** How an order's total is made up, for display: "2 × ₹70", with other-rate
 *  thalis "8 × ₹110 + 1 × ₹140 + 1 × ₹80", with extras "… + 2 Roti × ₹10". */
export function orderBreakdown(order: OrderPricing): string {
  const quantity = order.quantity ?? 1;
  const special = Math.min(order.specialQuantity ?? 0, quantity);
  const regular = Math.max(0, quantity - orderOtherRateThalis(order));
  const parts: string[] = [];
  if (regular > 0) parts.push(`${regular} × ${formatINR(order.unitPrice)}`);
  if (special > 0) parts.push(`${special} × ${formatINR(order.specialUnitPrice ?? 0)}`);
  for (const i of order.items ?? []) {
    parts.push(`${i.quantity}${i.name ? ` ${i.name}` : ''} × ${formatINR(i.unitPrice)}`);
  }
  return parts.join(' + ');
}

/** What the cook needs to know about a custom line: "2 Roti", "1 ₹140 thali". */
export function orderItemLabel(item: {
  kind: 'thali' | 'extra';
  name: string;
  quantity: number;
  unitPrice: number;
}): string {
  return `${item.quantity} ${item.name || `${formatINR(item.unitPrice)} thali`}`;
}

/** Days in a 'YYYY-MM' business month. */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y as number, m as number, 0)).getUTCDate();
}

/** "Dec 2026" for a 'YYYY-MM' business month. */
export function formatBusinessMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[(m as number) - 1]} ${y}`;
}

/** Shift a 'YYYY-MM' business month by `n` months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y as number, (m as number) - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The period to compare a range against: for a month-to-date range (1st → some
 *  day of the same month) the same days of the previous month, or the whole
 *  previous month when the range is a whole month; otherwise the equally long
 *  stretch that ends the day before `from`. */
export function previousRange(range: DateRange): DateRange {
  const month = range.from.slice(0, 7);
  if (range.from.endsWith('-01') && range.to.slice(0, 7) === month) {
    const prev = addMonths(month, -1);
    const lastDay = Number(range.to.slice(8));
    const day = lastDay === daysInMonth(month) ? daysInMonth(prev) : Math.min(lastDay, daysInMonth(prev));
    return { from: `${prev}-01`, to: `${prev}-${String(day).padStart(2, '0')}` };
  }
  const days = enumerateDates(range.from, range.to).length;
  return { from: addDays(range.from, -days), to: addDays(range.from, -1) };
}
