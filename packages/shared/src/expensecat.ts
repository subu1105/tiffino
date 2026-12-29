/**
 * Expense categories, purchase units and the "where did the money go" helpers
 * shared by the API and both clients.
 */

export const EXPENSE_CATEGORIES = [
  'sabzi',
  'kirana',
  'dairy',
  'gas',
  'packaging',
  'delivery',
  'maintenance',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  sabzi: 'Sabzi',
  kirana: 'Kirana / Ration',
  dairy: 'Dairy',
  gas: 'Cooking gas',
  packaging: 'Packaging',
  delivery: 'Delivery / Petrol',
  maintenance: 'Repair & bills',
  other: 'Other',
};

export const EXPENSE_CATEGORY_ICONS: Record<ExpenseCategory, string> = {
  sabzi: '🥬',
  kirana: '🛒',
  dairy: '🥛',
  gas: '🔥',
  packaging: '📦',
  delivery: '🛵',
  maintenance: '🔧',
  other: '🧾',
};

/** Raw material that goes into the thali — the "food cost". */
export const FOOD_COST_CATEGORIES: readonly ExpenseCategory[] = ['sabzi', 'kirana', 'dairy'];

export const EXPENSE_UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'pkt', 'dozen'] as const;
export type ExpenseUnit = (typeof EXPENSE_UNITS)[number];

/** A category budget turns amber at this share of the month's budget, red at 100%. */
export const BUDGET_WARNING_PERCENT = 80;
export type BudgetStatus = 'none' | 'ok' | 'warning' | 'over';

export function budgetStatus(spent: number, budget: number | null): BudgetStatus {
  if (budget === null || budget <= 0) return 'none';
  const percent = (spent / budget) * 100;
  if (percent >= 100) return 'over';
  return percent >= BUDGET_WARNING_PERCENT ? 'warning' : 'ok';
}

/** Keywords (English + Hinglish) per category, checked in this order so that
 *  "Gas cylinder" is gas and "Milk packet" is dairy, not packaging. */
const KEYWORDS: [ExpenseCategory, string[]][] = [
  ['gas', ['gas', 'cylinder', 'lpg', 'koyla', 'coal', 'lakdi']],
  [
    'dairy',
    ['milk', 'doodh', 'dudh', 'dahi', 'curd', 'paneer', 'butter', 'makhan', 'ghee', 'cream', 'chaas', 'chhachh', 'mawa', 'khoya'],
  ],
  [
    'delivery',
    ['petrol', 'diesel', 'fuel', 'delivery', 'auto', 'rickshaw', 'rapido', 'porter', 'bike', 'scooty', 'scooter', 'puncture', 'tempo', 'transport', 'bhada'],
  ],
  [
    'packaging',
    ['pack', 'dabba', 'container', 'foil', 'silver', 'box', 'polythene', 'poly', 'bag', 'thaili', 'thela', 'plastic', 'tape', 'rubber', 'spoon', 'chammach', 'tissue', 'napkin', 'sticker', 'label', 'parcel', 'tiffin'],
  ],
  [
    'sabzi',
    ['sabzi', 'sabji', 'subzi', 'subji', 'veg', 'mandi', 'tamatar', 'tomato', 'pyaz', 'pyaj', 'onion', 'aloo', 'aalu', 'alu', 'potato', 'mirch', 'dhaniya', 'dhania', 'adrak', 'ginger', 'lehsun', 'lahsun', 'garlic', 'gobhi', 'gobi', 'bhindi', 'palak', 'matar', 'nimbu', 'lemon', 'gajar', 'baingan', 'lauki', 'kaddu', 'shimla', 'kheera', 'cucumber', 'fruit', 'methi', 'pudina', 'tori', 'karela', 'arbi', 'mooli'],
  ],
  [
    'kirana',
    ['atta', 'aata', 'rice', 'chawal', 'dal', 'daal', 'oil', 'tel', 'masala', 'namak', 'salt', 'sugar', 'chini', 'cheeni', 'shakkar', 'besan', 'maida', 'sooji', 'suji', 'rajma', 'chana', 'chole', 'kirana', 'ration', 'rashan', 'grocery', 'haldi', 'jeera', 'spice', 'poha', 'soya', 'chai', 'tea', 'achar', 'pickle', 'papad', 'gud', 'jaggery', 'wheat', 'gehu', 'moong', 'urad', 'toor', 'arhar', 'masoor', 'lobia', 'sabudana', 'refined', 'sarso', 'mustard'],
  ],
  [
    'maintenance',
    ['repair', 'service', 'plumber', 'electrician', 'mixer', 'bartan', 'utensil', 'clean', 'safai', 'soap', 'sabun', 'vim', 'harpic', 'jhadu', 'pocha', 'bulb', 'bill', 'recharge', 'water', 'pani', 'bijli', 'electric', 'light', 'rent', 'kiraya', 'wifi', 'internet', 'mobile'],
  ],
];

/** Best-guess category from the free-text item name ("Tamatar 5kg" → sabzi).
 *  A keyword matches at the start of a word, so "oil" never matches "foil". */
export function guessExpenseCategory(item: string): ExpenseCategory {
  const text = ` ${item.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
  for (const [category, words] of KEYWORDS) {
    if (words.some((w) => text.includes(` ${w}`))) return category;
  }
  return 'other';
}

/** Rupees per unit, to two decimals; null when no quantity was recorded. */
export function expenseRate(amount: number, quantity: number | null | undefined): number | null {
  if (!quantity || quantity <= 0) return null;
  return Math.round((amount / quantity) * 100) / 100;
}

function trimNumber(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

/** "20 kg @ ₹40/kg" — empty when the expense has no quantity. */
export function formatExpenseQuantity(expense: {
  amount: number;
  quantity?: number | null;
  unit?: ExpenseUnit | null;
}): string {
  const rate = expenseRate(expense.amount, expense.quantity);
  if (rate === null || !expense.unit) return '';
  return `${trimNumber(expense.quantity as number)} ${expense.unit} @ ₹${rate.toLocaleString('en-IN')}/${expense.unit}`;
}

/** Signed change of `current` against `previous` in percent (one decimal);
 *  null when there is nothing to compare with. */
export function changePercent(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

/** "▲ 22%" / "▼ 8%" / "" — for showing a change next to an amount. */
export function formatChange(percent: number | null): string {
  if (percent === null || percent === 0) return '';
  return `${percent > 0 ? '▲' : '▼'} ${Math.abs(percent)}%`;
}

/** "Tamatar " and "tamatar" are the same item. */
export function expenseItemKey(item: string): string {
  return item.trim().toLowerCase().replace(/\s+/g, ' ');
}
