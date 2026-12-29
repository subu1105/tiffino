/**
 * Query-key catalog + typed fetchers. Every screen talks to the API through
 * these, so invalidation stays consistent:
 *   ['dashboard']                 — summary, order-statistics
 *   ['sheet', date]               — the Daily Orders booking sheet
 *   ['customers']                 — list / detail / prices
 *   ['payments']                  — payment lists & balances
 *   ['reports']                   — daily report, customer orders
 *   ['expenses']                  — book, insights, items, catalog, budgets, fixed costs
 *   ['cook-account']              — what the cook earned vs what was paid
 *   ['alarms']                    — owner alarms (also re-schedules the phone)
 */
import type {
  AlarmDTO,
  BookingSheetRowDTO,
  CookAccountDTO,
  ExpenseCatalogItemDTO,
  ExpenseItemDetailDTO,
  ExpenseItemsDTO,
  SaveAlarmInput,
  CookAttendanceDTO,
  CookAttendanceSummaryDTO,
  CookEntryDTO,
  CookLedgerDTO,
  BulkBookResultDTO,
  CustomerBalanceDTO,
  CustomerDTO,
  CustomerStatsDTO,
  DailyReportDTO,
  DashboardSummaryDTO,
  MealType,
  ExpenseBookDayDTO,
  ExpenseBudgetsDTO,
  ExpenseCategory,
  ExpenseDTO,
  ExpenseInsightsDTO,
  ExpenseUnit,
  FixedCostDTO,
  OrderDTO,
  OrderItemDTO,
  OrderStatisticsDTO,
  PaymentDTO,
  PriceHistoryDTO,
  ProfitLossDTO,
  StatementDTO,
  KitchenListDTO,
  TableReportDTO,
} from '@tiffino/shared';
import { api, apiDelete, apiGet, apiPatch, apiPost, apiPut, type Enveloped } from '@/lib/api';

/* ---------------- dashboard ---------------- */

export async function fetchDashboardSummary(date?: string): Promise<DashboardSummaryDTO> {
  return (await apiGet<DashboardSummaryDTO>('/dashboard/summary', date ? { date } : undefined)).data;
}

export async function fetchOrderStatistics(from: string, to: string): Promise<OrderStatisticsDTO> {
  return (await apiGet<OrderStatisticsDTO>('/dashboard/order-statistics', { from, to })).data;
}

/* ---------------- orders ---------------- */

export async function fetchBookingSheet(date: string, q?: string): Promise<BookingSheetRowDTO[]> {
  return (await apiGet<BookingSheetRowDTO[]>('/orders/sheet', { date, ...(q ? { q } : {}) })).data;
}

export function bookOrder(input: {
  customerId: string;
  orderDate: string;
  mealType: MealType;
  quantity?: number;
  priceOverride?: number;
}): Promise<OrderDTO> {
  return apiPost<OrderDTO>('/orders', input);
}

export function updateOrderPrice(orderId: string, unitPrice: number): Promise<OrderDTO> {
  return apiPatch<OrderDTO>(`/orders/${orderId}/price`, { unitPrice });
}

/** The cook's list for one meal, grouped by delivery location. */
export async function fetchKitchenList(date: string, mealType: MealType): Promise<KitchenListDTO> {
  return (await apiGet<KitchenListDTO>('/orders/kitchen-list', { date, mealType })).data;
}

/** Delivery locations already in use — suggestions for the customer form. */
export async function fetchLocations(): Promise<string[]> {
  return (await apiGet<string[]>('/customers/locations')).data;
}

export function updateOrderNote(orderId: string, note: string): Promise<OrderDTO> {
  return apiPatch<OrderDTO>(`/orders/${orderId}/note`, { note });
}

export function updateOrderSpecial(
  orderId: string,
  specialQuantity: number,
  specialUnitPrice: number,
): Promise<OrderDTO> {
  return apiPatch<OrderDTO>(`/orders/${orderId}/special`, { specialQuantity, specialUnitPrice });
}

/** Replace a booking's custom lines (other-rate thalis, extras); [] clears them. */
export function updateOrderItems(orderId: string, items: OrderItemDTO[]): Promise<OrderDTO> {
  return apiPut<OrderDTO>(`/orders/${orderId}/items`, { items });
}

export function updateOrderQuantity(orderId: string, quantity: number): Promise<OrderDTO> {
  return apiPatch<OrderDTO>(`/orders/${orderId}/quantity`, { quantity });
}

export function bulkBook(input: {
  orderDate: string;
  mealType: MealType;
  mode: 'all-regular' | 'selected';
  customerIds?: string[];
}): Promise<BulkBookResultDTO> {
  return apiPost<BulkBookResultDTO>('/orders/bulk-book', input);
}

export function updateOrderStatus(orderId: string, status: 'prepared' | 'delivered'): Promise<OrderDTO> {
  return apiPatch<OrderDTO>(`/orders/${orderId}/status`, { status });
}

export function cancelOrder(orderId: string, reason: string): Promise<OrderDTO> {
  return apiPatch<OrderDTO>(`/orders/${orderId}/cancel`, { reason });
}

export async function fetchOrders(params: {
  customerId?: string;
  from?: string;
  to?: string;
  mealType?: MealType;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<Enveloped<OrderDTO[]>> {
  return apiGet<OrderDTO[]>('/orders', params);
}

/* ---------------- customers ---------------- */

export interface CustomersListParams {
  q?: string;
  type?: string;
  status?: string;
  page?: number;
  limit?: number;
  todayStatus?: '0' | '1';
}

export async function fetchCustomers(params: CustomersListParams): Promise<Enveloped<CustomerDTO[]>> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') clean[k] = v;
  }
  return apiGet<CustomerDTO[]>('/customers', clean);
}

export interface CustomerDetail {
  customer: CustomerDTO;
  stats: CustomerStatsDTO;
}

export async function fetchCustomer(id: string): Promise<CustomerDetail> {
  return (await apiGet<CustomerDetail>(`/customers/${id}`)).data;
}

export interface CustomerPrices {
  lunchPrice: number;
  dinnerPrice: number;
  history: PriceHistoryDTO[];
}

export async function fetchCustomerPrices(id: string): Promise<CustomerPrices> {
  return (await apiGet<CustomerPrices>(`/customers/${id}/prices`)).data;
}

export function createCustomer(body: unknown): Promise<CustomerDTO> {
  return apiPost<CustomerDTO>('/customers', body);
}

export function updateCustomer(id: string, body: unknown): Promise<CustomerDTO> {
  return apiPut<CustomerDTO>(`/customers/${id}`, body);
}

export function updateCustomerPrices(
  id: string,
  body: { breakfastPrice?: number; lunchPrice: number; dinnerPrice: number; effectiveDate?: string },
): Promise<CustomerPrices> {
  return apiPut<CustomerPrices>(`/customers/${id}/prices`, body);
}

export function setCustomerStatus(id: string, status: 'active' | 'inactive'): Promise<CustomerDTO> {
  return apiPatch<CustomerDTO>(`/customers/${id}/status`, { status });
}

/* ---------------- payments ---------------- */

export interface CustomerPayments {
  payments: PaymentDTO[];
  balance: CustomerBalanceDTO;
}

export async function fetchCustomerPayments(customerId: string): Promise<CustomerPayments> {
  return (await apiGet<CustomerPayments>(`/payments/customer/${customerId}`)).data;
}

export function recordPayment(body: unknown): Promise<PaymentDTO> {
  return apiPost<PaymentDTO>('/payments', body);
}

/* ---------------- reports ---------------- */

export async function fetchDailyReport(date: string): Promise<DailyReportDTO> {
  return (await apiGet<DailyReportDTO>('/reports/daily', { date })).data;
}

export interface CustomerOrdersReport {
  orders: OrderDTO[];
  totalOrders: number;
  totalAmount: number;
}

export async function fetchCustomerOrdersReport(params: {
  customerId: string;
  from?: string;
  to?: string;
}): Promise<CustomerOrdersReport> {
  const clean: Record<string, unknown> = { customerId: params.customerId };
  if (params.from) clean.from = params.from;
  if (params.to) clean.to = params.to;
  return (await apiGet<CustomerOrdersReport>('/reports/customer-orders', clean)).data;
}

/* ---------------- PDF table reports ---------------- */

/** Orders in a range as table data — rendered to a PDF on the device. */
export async function fetchOrdersReportTable(from: string, to: string): Promise<TableReportDTO> {
  return (await apiGet<TableReportDTO>('/reports/export', { from, to })).data;
}

/** All-time per-customer ledger: tiffin counts + billed/paid/pending. */
export async function fetchCustomerSummaryTable(): Promise<TableReportDTO> {
  return (await apiGet<TableReportDTO>('/reports/customer-summary/export')).data;
}

/* ---------------- statements ---------------- */

export function createStatement(input: {
  customerId: string;
  periodLabel: string;
  from?: string;
  to?: string;
}): Promise<StatementDTO> {
  const body: Record<string, unknown> = {
    customerId: input.customerId,
    periodLabel: input.periodLabel,
  };
  if (input.from) body.from = input.from;
  if (input.to) body.to = input.to;
  return apiPost<StatementDTO>('/statements', body);
}

/** Without customerId: recent statements for ALL customers, name-wise. */
export async function fetchStatements(customerId?: string): Promise<StatementDTO[]> {
  return (await apiGet<StatementDTO[]>('/statements', customerId ? { customerId } : undefined)).data;
}

export function deleteStatement(id: string): Promise<{ message: string }> {
  return apiDelete<{ message: string }>(`/statements/${id}`);
}

/* ---------------- expenses & profit/loss ---------------- */

export function addExpense(input: {
  expenseDate: string;
  item: string;
  amount: number;
  notes?: string;
  category: ExpenseCategory;
  /** Optional "how much was bought" — always given together. */
  quantity?: number;
  unit?: ExpenseUnit;
}): Promise<ExpenseDTO> {
  return apiPost<ExpenseDTO>('/expenses', { notes: '', ...input });
}

export function updateExpenseCategory(id: string, category: ExpenseCategory): Promise<ExpenseDTO> {
  return apiPatch<ExpenseDTO>(`/expenses/${id}/category`, { category });
}

/** Category-wise spend, top items, rate changes and cost per plate. */
export async function fetchExpenseInsights(from: string, to: string): Promise<ExpenseInsightsDTO> {
  return (await apiGet<ExpenseInsightsDTO>('/expenses/insights', { from, to })).data;
}

/** This month's spend against each category's budget. */
export async function fetchExpenseBudgets(): Promise<ExpenseBudgetsDTO> {
  return (await apiGet<ExpenseBudgetsDTO>('/expenses/budgets')).data;
}

/** amount 0 removes the budget. */
export function setExpenseBudget(category: ExpenseCategory, amount: number): Promise<ExpenseBudgetsDTO> {
  return apiPut<ExpenseBudgetsDTO>(`/expenses/budgets/${category}`, { amount });
}

export function deleteExpense(id: string): Promise<{ message: string }> {
  return apiDelete<{ message: string }>(`/expenses/${id}`);
}

export async function fetchExpenseBook(
  from: string,
  to: string,
): Promise<{ days: ExpenseBookDayDTO[]; grandTotal: number }> {
  return (
    await apiGet<{ days: ExpenseBookDayDTO[]; grandTotal: number }>('/expenses/book', { from, to })
  ).data;
}

export async function fetchExpensesTable(from: string, to: string): Promise<TableReportDTO> {
  return (await apiGet<TableReportDTO>('/expenses/export', { from, to })).data;
}

export async function fetchProfitLoss(params: {
  filter?: 'today' | 'yesterday' | 'this-week' | 'this-month';
  from?: string;
  to?: string;
}): Promise<ProfitLossDTO> {
  return (await apiGet<ProfitLossDTO>('/expenses/profit-loss', params)).data;
}

/** Every item bought in the range, costliest first. */
export async function fetchExpenseItems(from: string, to: string): Promise<ExpenseItemsDTO> {
  return (await apiGet<ExpenseItemsDTO>('/expenses/items', { from, to })).data;
}

/** One item's account: spend, rate, share and every purchase. */
export async function fetchExpenseItemDetail(
  item: string,
  from: string,
  to: string,
): Promise<ExpenseItemDetailDTO> {
  return (await apiGet<ExpenseItemDetailDTO>('/expenses/items/detail', { item, from, to })).data;
}

/** The item list: saved items plus everything bought in the last six months. */
export async function fetchExpenseCatalog(): Promise<ExpenseCatalogItemDTO[]> {
  return (await apiGet<ExpenseCatalogItemDTO[]>('/expenses/catalog')).data;
}

export function saveExpenseItem(input: {
  name: string;
  category: ExpenseCategory;
  unit: ExpenseUnit | null;
}): Promise<ExpenseCatalogItemDTO> {
  return apiPost<ExpenseCatalogItemDTO>('/expenses/catalog', input);
}

export function deleteExpenseItem(id: string): Promise<{ message: string }> {
  return apiDelete<{ message: string }>(`/expenses/catalog/${id}`);
}

/* ---------------- monthly fixed costs (rent, cylinder…) ---------------- */

export async function fetchFixedCosts(): Promise<FixedCostDTO[]> {
  return (await apiGet<FixedCostDTO[]>('/expenses/fixed-costs')).data;
}

export function addFixedCost(input: {
  item: string;
  amount: number;
  month: string;
  recurring: boolean;
}): Promise<FixedCostDTO> {
  return apiPost<FixedCostDTO>('/expenses/fixed-costs', { notes: '', ...input });
}

export function stopFixedCost(id: string, endMonth: string): Promise<FixedCostDTO> {
  return apiPatch<FixedCostDTO>(`/expenses/fixed-costs/${id}/stop`, { endMonth });
}

export function deleteFixedCost(id: string): Promise<{ message: string }> {
  return apiDelete<{ message: string }>(`/expenses/fixed-costs/${id}`);
}

/* ---------------- cook ledger ---------------- */

export function addCookEntry(input: {
  entryDate: string;
  kind: 'paid' | 'return';
  amount: number;
  notes?: string;
}): Promise<CookEntryDTO> {
  return apiPost<CookEntryDTO>('/cook-ledger', { notes: '', ...input });
}

export function deleteCookEntry(id: string): Promise<{ message: string }> {
  return apiDelete<{ message: string }>(`/cook-ledger/${id}`);
}

export async function fetchCookLedger(from?: string, to?: string): Promise<CookLedgerDTO> {
  const params: Record<string, string> = {};
  if (from) params.from = from;
  if (to) params.to = to;
  return (await apiGet<CookLedgerDTO>('/cook-ledger', params)).data;
}

export function markCookAttendance(input: {
  date: string;
  status: 'worked' | 'half-day' | 'leave';
  dailyRate?: number;
}): Promise<CookAttendanceDTO> {
  return apiPost<CookAttendanceDTO>('/cook-ledger/attendance', input);
}

export async function fetchCookAttendance(
  from?: string,
  to?: string,
): Promise<CookAttendanceSummaryDTO> {
  const params: Record<string, string> = {};
  if (from) params.from = from;
  if (to) params.to = to;
  return (await apiGet<CookAttendanceSummaryDTO>('/cook-ledger/attendance', params)).data;
}

export function deleteCookAttendance(id: string): Promise<{ message: string }> {
  return apiDelete<{ message: string }>(`/cook-ledger/attendance/${id}`);
}

/** Wages earned by attendance against money paid — what is still due. */
export async function fetchCookAccount(from?: string, to?: string): Promise<CookAccountDTO> {
  const params: Record<string, string> = {};
  if (from) params.from = from;
  if (to) params.to = to;
  return (await apiGet<CookAccountDTO>('/cook-ledger/account', params)).data;
}

/* ---------------- alarms (owner only) ---------------- */

export type AlarmInput = Omit<SaveAlarmInput, 'notes' | 'date' | 'weekdays' | 'enabled'> &
  Partial<Pick<SaveAlarmInput, 'notes' | 'date' | 'weekdays' | 'enabled'>>;

export async function fetchAlarms(): Promise<AlarmDTO[]> {
  return (await apiGet<AlarmDTO[]>('/alarms')).data;
}

export function createAlarm(input: AlarmInput): Promise<AlarmDTO> {
  return apiPost<AlarmDTO>('/alarms', input);
}

export function updateAlarm(id: string, input: AlarmInput): Promise<AlarmDTO> {
  return apiPut<AlarmDTO>(`/alarms/${id}`, input);
}

export function deleteAlarm(id: string): Promise<{ message: string }> {
  return apiDelete<{ message: string }>(`/alarms/${id}`);
}
