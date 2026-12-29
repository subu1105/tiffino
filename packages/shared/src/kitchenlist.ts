/**
 * The kitchen list — what the cook needs for one meal: tiffins grouped by
 * delivery location, and per customer the count, special thalis and add-ons.
 * Shared so web and mobile produce the same WhatsApp text and PDF.
 */
import { MEAL_LABELS, type MealType } from './constants';
import { formatBusinessDate } from './dates';
import type { TableReportDTO } from './tablereport';

/** Shown for customers that have no location set. */
export const NO_LOCATION_LABEL = 'No location';

/** Where a customer's tiffin goes for one meal: that meal's own location when
 *  set, otherwise their main location. */
export function locationForMeal(
  customer: {
    location?: string | null;
    breakfastLocation?: string | null;
    dinnerLocation?: string | null;
  },
  meal: MealType,
): string {
  const own =
    meal === 'breakfast'
      ? customer.breakfastLocation
      : meal === 'dinner'
        ? customer.dinnerLocation
        : '';
  return (own ?? '').trim() || (customer.location ?? '').trim();
}

/** Sort by location A→Z (case-insensitive), no-location last. Stable, so the
 *  incoming order (names A→Z) is kept inside each location. */
export function compareLocations(a: string, b: string): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b, 'en', { sensitivity: 'base' });
}

export interface KitchenListItemDTO {
  customerId: string;
  customerName: string;
  quantity: number;
  /** How many of `quantity` are special thalis. */
  specialQuantity: number;
  /** Custom lines of the booking, ready to read: "2 Roti", "1 ₹140 thali". */
  itemLabels: string[];
  /** The customer's standing add-on (e.g. "5 roti"). */
  cookNote: string;
  /** Message for the cook about this day's booking only. */
  orderNote: string;
}

export interface KitchenListLocationDTO {
  /** '' = customers without a location. */
  location: string;
  tiffins: number;
  items: KitchenListItemDTO[];
}

export interface KitchenListDTO {
  date: string;
  mealType: MealType;
  totalTiffins: number;
  locations: KitchenListLocationDTO[];
}

/** "1 special thali · 5 roti" — the extras for one customer, '' if none. */
export function kitchenItemExtras(item: KitchenListItemDTO): string {
  const parts: string[] = [];
  if (item.specialQuantity > 0) {
    parts.push(`${item.specialQuantity} special thali${item.specialQuantity > 1 ? 's' : ''}`);
  }
  parts.push(...(item.itemLabels ?? []));
  if (item.cookNote) parts.push(item.cookNote);
  if (item.orderNote) parts.push(item.orderNote);
  return parts.join(' · ');
}

/** Plain text for WhatsApp (asterisks render as bold there). */
export function buildKitchenListText(list: KitchenListDTO): string {
  const lines: string[] = [
    `*${MEAL_LABELS[list.mealType]} — ${formatBusinessDate(list.date)}*`,
    `Total: ${list.totalTiffins} tiffin`,
  ];
  for (const loc of list.locations) {
    lines.push('', `*${loc.tiffins} — ${loc.location || NO_LOCATION_LABEL}*`);
    for (const item of loc.items) {
      const extras = kitchenItemExtras(item);
      lines.push(`  ${item.quantity} ${item.customerName}${extras ? ` — ${extras}` : ''}`);
    }
  }
  if (list.locations.length === 0) lines.push('', 'No orders booked.');
  return lines.join('\n');
}

/** The same list as a table report, for the PDF. */
export function kitchenListToTableReport(list: KitchenListDTO): TableReportDTO {
  const rows: (string | number)[][] = [];
  for (const loc of list.locations) {
    loc.items.forEach((item, idx) => {
      rows.push([
        idx === 0 ? `${loc.location || NO_LOCATION_LABEL} (${loc.tiffins})` : '',
        item.customerName,
        item.quantity,
        kitchenItemExtras(item),
      ]);
    });
  }
  return {
    title: `Kitchen List — ${MEAL_LABELS[list.mealType]}`,
    periodLabel: formatBusinessDate(list.date),
    filename: `tiffino-kitchen-${list.mealType}-${list.date}`,
    summary: [
      { label: 'Total tiffins', value: String(list.totalTiffins) },
      { label: 'Locations', value: String(list.locations.length) },
    ],
    columns: [
      { label: 'Location' },
      { label: 'Customer' },
      { label: 'Tiffins', numeric: true },
      { label: 'Special / add-on' },
    ],
    rows,
    totalRow: ['Total', '', list.totalTiffins, ''],
  };
}
