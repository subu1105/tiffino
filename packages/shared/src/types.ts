import type {
  CustomerStatus,
  CustomerType,
  ErrorCode,
  MealType,
  OrderStatus,
  PaymentMethod,
  Permission,
  Role,
  UserStatus,
} from './constants';
import type { BudgetStatus, ExpenseCategory, ExpenseUnit } from './expensecat';
import type { AlarmRepeat } from './schemas/alarm';

/* ---------- API envelope ---------- */

export interface ApiMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  meta?: ApiMeta;
}

export interface ApiErrorBody {
  success: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiErrorBody;

/* ---------- DTOs (what the API serialises) ---------- */

export interface UserDTO {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  permissions: Permission[];
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResultDTO {
  user: UserDTO;
  accessToken: string;
  /** Present for mobile clients; web receives it as an httpOnly cookie instead. */
  refreshToken?: string;
}

export interface CustomerDTO {
  id: string;
  fullName: string;
  mobile: string;
  address: string;
  /** Delivery location / route (lunch, and the default for every meal); '' = not set. */
  location: string;
  /** Different place for that meal only; '' = same as `location`. */
  breakfastLocation: string;
  dinnerLocation: string;
  /** Standing add-on for the cook, shown on the kitchen list; '' = none. */
  cookNote: string;
  type: CustomerType;
  breakfastPrice: number;
  lunchPrice: number;
  dinnerPrice: number;
  joiningDate: string;
  status: CustomerStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
  /** Present when requested with todayStatus=1. */
  todayBreakfast?: OrderStatus | null;
  todayLunch?: OrderStatus | null;
  todayDinner?: OrderStatus | null;
}

export interface PriceHistoryDTO {
  id: string;
  customerId: string;
  breakfastPrice: number;
  lunchPrice: number;
  dinnerPrice: number;
  prevBreakfastPrice: number | null;
  prevLunchPrice: number | null;
  prevDinnerPrice: number | null;
  effectiveDate: string;
  changedByName: string;
  createdAt: string;
}

export interface OrderItemDTO {
  /** thali = some of the order's tiffins at this rate · extra = on top. */
  kind: 'thali' | 'extra';
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface OrderDTO {
  id: string;
  customerId: string;
  customerName: string;
  customerMobile?: string;
  orderDate: string;
  mealType: MealType;
  customerTypeSnapshot: CustomerType;
  /** TOTAL for the booking — see orderLineTotal (aggregations stay simple). */
  price: number;
  unitPrice: number;
  quantity: number;
  /** How many of `quantity` are special thalis, billed at `specialUnitPrice`
   *  instead of `unitPrice`. 0 = none. */
  specialQuantity: number;
  specialUnitPrice: number;
  /** Custom lines typed in by hand: other-rate thalis (inside `quantity`) and
   *  extras on top (roti…). `price` already includes them. */
  items: OrderItemDTO[];
  /** Message for the cook about this booking only; '' = none. */
  note: string;
  priceOverridden: boolean;
  status: OrderStatus;
  active: boolean;
  cancelledAt: string | null;
  cancellationReason: string;
  createdByName?: string;
  createdAt: string;
  updatedAt: string;
}

/** One row of the Daily Orders screen: a customer plus their bookings for the date. */
export interface BookingSheetRowDTO {
  customer: Pick<
    CustomerDTO,
    | 'id'
    | 'fullName'
    | 'mobile'
    | 'type'
    | 'location'
    | 'breakfastLocation'
    | 'dinnerLocation'
    | 'cookNote'
    | 'breakfastPrice'
    | 'lunchPrice'
    | 'dinnerPrice'
  >;
  breakfast: OrderDTO | null;
  lunch: OrderDTO | null;
  dinner: OrderDTO | null;
}

export interface BulkBookResultDTO {
  booked: number;
  skipped: number;
  skippedCustomers: {
    id: string;
    fullName: string;
    reason: 'already-booked' | 'inactive' | 'no-price';
  }[];
}

export interface PaymentDTO {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentDate: string;
  method: PaymentMethod;
  notes: string;
  recordedByName: string;
  createdAt: string;
  /** Set when this payment was settled against a specific statement. */
  statementId: string | null;
  statementPeriodLabel: string | null;
}

export interface CustomerBalanceDTO {
  totalBilled: number;
  totalPaid: number;
  pending: number;
}

export interface CustomerStatsDTO extends CustomerBalanceDTO {
  totalBreakfastOrders: number;
  totalLunchOrders: number;
  totalDinnerOrders: number;
  cancelledOrders: number;
}

/** A generated-statement record: proof of what was billed to the customer and
 *  what was pending at that moment — compare with later payments. */
export interface StatementDTO {
  id: string;
  customerId: string;
  customerName: string;
  periodLabel: string;
  from: string | null;
  to: string | null;
  totalTiffins: number;
  breakfastCount: number;
  lunchCount: number;
  dinnerCount: number;
  /** Amount for the statement period (active orders only). */
  periodAmount: number;
  /** All-time position at generation time. */
  totalBilled: number;
  totalPaid: number;
  pending: number;
  generatedByName: string;
  createdAt: string;
  /** Money recorded AFTER this statement was generated — the settlement check. */
  receivedSince: number;
  /** settled: received ≥ pending (or nothing was owed) · partial: some received
   *  · awaiting: nothing received yet. */
  settlementStatus: 'settled' | 'partial' | 'awaiting';
}

/* ---------- Expenses & Profit/Loss ---------- */

export interface ExpenseDTO {
  id: string;
  expenseDate: string;
  item: string;
  amount: number;
  /** Chosen at entry, or guessed from the item name for older entries. */
  category: ExpenseCategory;
  /** How much was bought (e.g. 20 with unit 'kg'); null when not recorded. */
  quantity: number | null;
  unit: ExpenseUnit | null;
  notes: string;
  recordedByName: string;
  createdAt: string;
}

/** One day of the expense book: all items of that date plus the day total. */
export interface ExpenseBookDayDTO {
  date: string;
  items: ExpenseDTO[];
  total: number;
}

export interface ProfitLossPointDTO {
  date: string;
  revenue: number;
  /** Kharcha-book total + cook wage + fixed-cost share for the day. */
  expense: number;
  /** Portion of `expense` that is the cook's worked-day wage. */
  cookWage: number;
  /** Portion of `expense` that is this day's share of monthly fixed costs. */
  fixedCost: number;
  profit: number;
}

/** A monthly fixed cost (room rent, gas cylinder…), spread over its month's days. */
export interface FixedCostDTO {
  id: string;
  item: string;
  /** The full monthly amount. */
  amount: number;
  /** 'YYYY-MM' — the month it applies to, or the first month when recurring. */
  month: string;
  recurring: boolean;
  /** Last month a recurring cost is charged; null = still running. */
  endMonth: string | null;
  notes: string;
  recordedByName: string;
  createdAt: string;
}

export interface ProfitLossDTO {
  from: string;
  to: string;
  /** Tiffin revenue: active orders' snapshotted prices in the range. */
  revenue: number;
  /** Kharcha-book total + cook wages + fixed-cost share. */
  expense: number;
  /** Portion of `expense` from the cook's worked days. */
  cookWage: number;
  /** Portion of `expense` from monthly fixed costs, pro-rated to the days in range. */
  fixedCost: number;
  /** Each fixed cost's share inside this range. */
  fixedCosts: { item: string; amount: number }[];
  profit: number;
  byDate: ProfitLossPointDTO[];
}

/* ---------- Where the money went ---------- */

/** A slice of total cost: an expense category, the cook's wage or fixed costs. */
export type SpendBucketKey = ExpenseCategory | 'cook' | 'fixed';

export interface SpendBucketDTO {
  key: SpendBucketKey;
  label: string;
  amount: number;
  /** Number of expense-book entries (0 for cook / fixed). */
  count: number;
  /** Same bucket in the comparison period. */
  previousAmount: number;
  /** Share of total cost; null when nothing was spent. */
  sharePercent: number | null;
  /** Share of revenue; null when there is no revenue. */
  revenuePercent: number | null;
  /** Signed change vs the comparison period; null when it had no spend. */
  changePercent: number | null;
}

/** Expense-book entries with the same item name, added up. */
export interface TopExpenseItemDTO {
  item: string;
  category: ExpenseCategory;
  amount: number;
  count: number;
  /** Total quantity bought in `unit`; null when no entry carried a quantity. */
  quantity: number | null;
  unit: ExpenseUnit | null;
  /** Average ₹ per unit in this period / the comparison period. */
  rate: number | null;
  previousRate: number | null;
  rateChangePercent: number | null;
}

export interface ExpenseInsightsDTO {
  from: string;
  to: string;
  /** The period every "vs before" figure is compared with. */
  previousFrom: string;
  previousTo: string;
  revenue: number;
  /** Expense book + cook wage + fixed-cost share. */
  totalCost: number;
  previousTotalCost: number;
  changePercent: number | null;
  /** Thalis / plates sold (active orders). */
  plates: number;
  previousPlates: number;
  /** Total cost ÷ plates, one decimal; null when nothing was sold. */
  costPerPlate: number | null;
  previousCostPerPlate: number | null;
  revenuePerPlate: number | null;
  /** Sabzi + kirana + dairy. */
  foodCost: number;
  foodCostPercent: number | null;
  foodCostPerPlate: number | null;
  /** Largest first; buckets with no spend in either period are left out. */
  buckets: SpendBucketDTO[];
  /** The ten biggest items of the expense book. */
  topItems: TopExpenseItemDTO[];
}

/** One item of the "All items" list: the top-item figures plus its share. */
export interface ExpenseItemSummaryDTO extends TopExpenseItemDTO {
  /** Share of the expense-book total in the range; null when nothing was spent. */
  sharePercent: number | null;
  previousAmount: number;
  changePercent: number | null;
}

export interface ExpenseItemsDTO {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  /** Expense-book total of the range (cook wage and fixed costs are not items). */
  total: number;
  /** Every item bought in the range, costliest first. */
  items: ExpenseItemSummaryDTO[];
}

/** One item's full account for a range. */
export interface ExpenseItemDetailDTO extends ExpenseItemSummaryDTO {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  /** Every purchase of the item in the range, newest first. */
  purchases: ExpenseDTO[];
}

/** An entry of the item list used to fill the add-expense form. */
export interface ExpenseCatalogItemDTO {
  /** Null for an item that only exists in past expenses (never saved). */
  id: string | null;
  name: string;
  category: ExpenseCategory;
  unit: ExpenseUnit | null;
  /** True when the owner added it to the list by hand. */
  saved: boolean;
  /** Times it was bought in the last six months. */
  timesBought: number;
}

export interface ExpenseBudgetDTO {
  category: ExpenseCategory;
  /** Monthly budget in rupees; null when none is set. */
  budget: number | null;
  spent: number;
  /** spent ÷ budget; null without a budget. */
  percent: number | null;
  status: BudgetStatus;
  /** Month-end spend at the current pace; null for a past/future month. */
  projected: number | null;
}

export interface ExpenseBudgetsDTO {
  /** 'YYYY-MM'. */
  month: string;
  budgets: ExpenseBudgetDTO[];
  totalBudget: number;
  /** Spend in the categories that have a budget. */
  totalSpent: number;
}

/* ---------- Cook ledger ---------- */

export interface CookEntryDTO {
  id: string;
  entryDate: string;
  /** paid = money given TO the cook · return = money the cook gave back. */
  kind: 'paid' | 'return';
  amount: number;
  notes: string;
  recordedByName: string;
  createdAt: string;
}

export interface CookLedgerDTO {
  entries: CookEntryDTO[];
  totalPaid: number;
  totalReturned: number;
  /** paid − returned: what has actually gone to the cook, net. */
  net: number;
}

export interface CookAttendanceDTO {
  id: string;
  date: string;
  status: 'worked' | 'half-day' | 'leave';
  /** Wage snapshot for that day (0 on leave) — flows into profit & loss. */
  dailyRate: number;
  recordedByName: string;
  createdAt: string;
}

export interface CookAttendanceSummaryDTO {
  days: CookAttendanceDTO[];
  workedDays: number;
  halfDays: number;
  leaveDays: number;
  /** Sum of worked-day wages in the range — the P&L cook cost. */
  wageTotal: number;
  /** Most recent worked-day rate ever (prefill for the next marking). */
  lastRate: number | null;
}

/** What the cook has earned against what has been paid — the amount still due. */
export interface CookAccountDTO {
  /** Null = from the very first entry / up to the latest. */
  from: string | null;
  to: string | null;
  workedDays: number;
  halfDays: number;
  leaveDays: number;
  /** Wages of the worked and half days in the range. */
  earned: number;
  paid: number;
  returned: number;
  /** Due carried in from before `from` (negative = paid in advance); 0 without `from`. */
  opening: number;
  /** opening + earned − paid + returned. Positive = still to pay the cook;
   *  negative = the cook holds an advance. */
  balance: number;
}

/* ---------- Alarms ---------- */

export interface AlarmDTO {
  id: string;
  title: string;
  notes: string;
  /** 'HH:mm', 24-hour. */
  time: string;
  repeat: AlarmRepeat;
  /** 'YYYY-MM-DD' for a one-time alarm, otherwise null. */
  date: string | null;
  /** 0 = Sunday … 6 = Saturday, for a weekly alarm; otherwise empty. */
  weekdays: number[];
  enabled: boolean;
  createdAt: string;
}

/* ---------- Dashboard ---------- */

export interface DashboardSummaryDTO {
  date: string;
  activeCustomers: number;
  regularCustomers: number;
  occasionalCustomers: number;
  breakfastOrders: number;
  lunchOrders: number;
  dinnerOrders: number;
  totalOrders: number;
  expectedRevenue: number;
  /** All-time: billed (active orders) − collected (payments). */
  pendingPayments: number;
  /** Office accounts on their own — these figures are INCLUDED in the totals
   *  above; this is the separate view of that slice. */
  office: {
    customers: number;
    /** Plates booked for `date`. */
    plates: number;
    /** Billed for `date`. */
    revenue: number;
    /** All-time billed − collected, office accounts only. */
    pending: number;
  };
  recentBookings: OrderDTO[];
  recentCustomers: Pick<CustomerDTO, 'id' | 'fullName' | 'type' | 'createdAt'>[];
}

export interface DashboardRevenueDTO {
  from: string;
  to: string;
  breakfastOrders: number;
  lunchOrders: number;
  dinnerOrders: number;
  totalOrders: number;
  breakfastRevenue: number;
  lunchRevenue: number;
  dinnerRevenue: number;
  totalRevenue: number;
  collected: number;
  /** Office accounts' slice of the figures above (already included in them). */
  officeOrders: number;
  officeRevenue: number;
  officeCollected: number;
}

export interface OrderStatisticsPointDTO {
  date: string;
  breakfast: number;
  lunch: number;
  dinner: number;
  breakfastRevenue: number;
  lunchRevenue: number;
  dinnerRevenue: number;
}

export interface OrderStatisticsDTO {
  from: string;
  to: string;
  points: OrderStatisticsPointDTO[];
}

/* ---------- Reports ---------- */

export interface DailyReportRowDTO {
  orderId: string;
  customerId: string;
  customerName: string;
  customerMobile: string;
  customerType: CustomerType;
  mealType: MealType;
  quantity: number;
  price: number;
  status: OrderStatus;
}

export interface DailyReportDTO {
  date: string;
  breakfastOrders: number;
  lunchOrders: number;
  dinnerOrders: number;
  totalTiffins: number;
  breakfastRevenue: number;
  lunchRevenue: number;
  dinnerRevenue: number;
  totalRevenue: number;
  cancelledOrders: number;
  rows: DailyReportRowDTO[];
}

export interface RevenueReportDTO {
  from: string;
  to: string;
  totalOrders: number;
  breakfastRevenue: number;
  lunchRevenue: number;
  dinnerRevenue: number;
  totalRevenue: number;
  collected: number;
  officeOrders: number;
  officeRevenue: number;
  officeCollected: number;
  byDate: OrderStatisticsPointDTO[];
}
