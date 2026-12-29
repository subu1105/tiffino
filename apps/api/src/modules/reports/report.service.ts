import { Types } from 'mongoose';
import type {
  CustomerOrdersReportQuery,
  DailyReportDTO,
  DailyReportQuery,
  DailyReportRowDTO,
  ExportReportQuery,
  OrderDTO,
  RevenueReportDTO,
  TableReportDTO,
} from '@tiffino/shared';
import {
  CUSTOMER_TYPE_LABELS,
  formatBusinessDate,
  formatINR,
  orderBreakdown,
  todayBusinessDate,
} from '@tiffino/shared';
import { Customer } from '../../models/Customer';
import { Order } from '../../models/Order';
import { Payment } from '../../models/Payment';
import { ApiError } from '../../utils/ApiError';
import { orderItems, serializeOrder } from '../../utils/serialize';
import * as dashboardService from '../dashboard/dashboard.service';

/** One day's orders with customer-wise rows. Cancelled orders are listed only
 *  when explicitly asked for (status filter) and never counted in revenue. */
export async function dailyReport(query: DailyReportQuery & { date: string }): Promise<DailyReportDTO> {
  const filter: Record<string, unknown> = { orderDate: query.date };
  if (query.mealType) filter.mealType = query.mealType;
  if (query.customerType) filter.customerTypeSnapshot = query.customerType;
  if (query.status) filter.status = query.status;
  else filter.active = true;

  const orders = await Order.find(filter).sort({ mealType: 1, customerNameSnapshot: 1 });

  const customers = await Customer.find({
    _id: { $in: [...new Set(orders.map((o) => String(o.customerId)))] },
  }).select('mobile');
  const mobileById = new Map(customers.map((c) => [c.id, c.mobile]));

  const rows: DailyReportRowDTO[] = orders.map((o) => ({
    orderId: o.id,
    customerId: String(o.customerId),
    customerName: o.customerNameSnapshot,
    customerMobile: mobileById.get(String(o.customerId)) ?? '',
    customerType: o.customerTypeSnapshot as DailyReportRowDTO['customerType'],
    mealType: o.mealType as DailyReportRowDTO['mealType'],
    quantity: o.quantity ?? 1,
    price: o.price,
    status: o.status as DailyReportRowDTO['status'],
  }));

  const activeRows = rows.filter((r) => r.status !== 'cancelled');
  const tiffins = (rs: DailyReportRowDTO[]) => rs.reduce((s, r) => s + r.quantity, 0);
  const amount = (rs: DailyReportRowDTO[]) => rs.reduce((s, r) => s + r.price, 0);
  const breakfastRows = activeRows.filter((r) => r.mealType === 'breakfast');
  const lunchRows = activeRows.filter((r) => r.mealType === 'lunch');
  const dinnerRows = activeRows.filter((r) => r.mealType === 'dinner');

  return {
    date: query.date,
    breakfastOrders: tiffins(breakfastRows),
    lunchOrders: tiffins(lunchRows),
    dinnerOrders: tiffins(dinnerRows),
    totalTiffins: tiffins(activeRows),
    breakfastRevenue: amount(breakfastRows),
    lunchRevenue: amount(lunchRows),
    dinnerRevenue: amount(dinnerRows),
    totalRevenue: amount(activeRows),
    cancelledOrders: tiffins(rows.filter((r) => r.status === 'cancelled')),
    rows,
  };
}

export async function customerOrdersReport(query: CustomerOrdersReportQuery): Promise<{
  orders: OrderDTO[];
  totalOrders: number;
  totalAmount: number;
}> {
  const customer = await Customer.findById(query.customerId);
  if (!customer) throw ApiError.notFound('Customer not found');

  const filter: Record<string, unknown> = { customerId: new Types.ObjectId(query.customerId) };
  if (query.from || query.to) {
    filter.orderDate = {
      ...(query.from ? { $gte: query.from } : {}),
      ...(query.to ? { $lte: query.to } : {}),
    };
  }
  if (query.mealType) filter.mealType = query.mealType;
  if (query.status) filter.status = query.status;

  const orders = await Order.find(filter).sort({ orderDate: -1, mealType: 1 });
  const active = orders.filter((o) => o.active);
  return {
    orders: orders.map((o) => serializeOrder(o, { customerMobile: customer.mobile })),
    totalOrders: active.reduce((s, o) => s + (o.quantity ?? 1), 0),
    totalAmount: active.reduce((s, o) => s + o.price, 0),
  };
}

export async function revenueReport(from: string, to: string): Promise<RevenueReportDTO> {
  const [rev, stats] = await Promise.all([
    dashboardService.revenue({ from, to }),
    dashboardService.orderStatistics({ from, to }),
  ]);
  return {
    from,
    to,
    totalOrders: rev.totalOrders,
    breakfastRevenue: rev.breakfastRevenue,
    lunchRevenue: rev.lunchRevenue,
    dinnerRevenue: rev.dinnerRevenue,
    totalRevenue: rev.totalRevenue,
    collected: rev.collected,
    officeOrders: rev.officeOrders,
    officeRevenue: rev.officeRevenue,
    officeCollected: rev.officeCollected,
    byDate: stats.points,
  };
}

/** All-time customer-wise ledger: every customer with their tiffin counts,
 *  billed amount (active orders only), payments received, and pending balance. */
export async function customerSummaryReport(): Promise<TableReportDTO> {
  const [customers, orderAgg, payAgg] = await Promise.all([
    Customer.find().sort({ fullName: 1 }),
    Order.aggregate<{
      _id: Types.ObjectId;
      breakfast: number;
      lunch: number;
      dinner: number;
      billed: number;
    }>([
      { $match: { active: true } },
      {
        $group: {
          _id: '$customerId',
          breakfast: {
            $sum: { $cond: [{ $eq: ['$mealType', 'breakfast'] }, { $ifNull: ['$quantity', 1] }, 0] },
          },
          lunch: {
            $sum: { $cond: [{ $eq: ['$mealType', 'lunch'] }, { $ifNull: ['$quantity', 1] }, 0] },
          },
          dinner: {
            $sum: { $cond: [{ $eq: ['$mealType', 'dinner'] }, { $ifNull: ['$quantity', 1] }, 0] },
          },
          billed: { $sum: '$price' },
        },
      },
    ]),
    Payment.aggregate<{ _id: Types.ObjectId; paid: number }>([
      { $group: { _id: '$customerId', paid: { $sum: '$amount' } } },
    ]),
  ]);

  const ordersById = new Map(orderAgg.map((o) => [String(o._id), o]));
  const paidById = new Map(payAgg.map((p) => [String(p._id), p.paid]));

  const totals = { breakfast: 0, lunch: 0, dinner: 0, billed: 0, paid: 0 };
  const rows = customers.map((c) => {
    const o = ordersById.get(c.id) ?? { breakfast: 0, lunch: 0, dinner: 0, billed: 0 };
    const paid = paidById.get(c.id) ?? 0;
    totals.breakfast += o.breakfast;
    totals.lunch += o.lunch;
    totals.dinner += o.dinner;
    totals.billed += o.billed;
    totals.paid += paid;
    return [
      c.fullName,
      c.mobile,
      CUSTOMER_TYPE_LABELS[c.type as keyof typeof CUSTOMER_TYPE_LABELS] ?? c.type,
      cap(c.status),
      o.breakfast,
      o.lunch,
      o.dinner,
      o.breakfast + o.lunch + o.dinner,
      o.billed,
      paid,
      o.billed - paid,
    ];
  });
  const totalTiffins = totals.breakfast + totals.lunch + totals.dinner;

  return {
    title: 'Customer Summary',
    periodLabel: 'All time',
    filename: `tiffino-customer-summary-${todayBusinessDate()}`,
    summary: [
      { label: 'Customers', value: String(customers.length) },
      { label: 'Total tiffins', value: totalTiffins.toLocaleString('en-IN') },
      { label: 'Total billed', value: formatINR(totals.billed) },
      { label: 'Paid', value: formatINR(totals.paid) },
      { label: 'Pending', value: formatINR(totals.billed - totals.paid) },
    ],
    columns: [
      { label: 'Customer' },
      { label: 'Mobile' },
      { label: 'Type' },
      { label: 'Status' },
      { label: 'Breakfast', numeric: true },
      { label: 'Lunch', numeric: true },
      { label: 'Dinner', numeric: true },
      { label: 'Total tiffins', numeric: true },
      { label: 'Amount (₹)', numeric: true },
      { label: 'Paid (₹)', numeric: true },
      { label: 'Pending (₹)', numeric: true },
    ],
    rows,
    totalRow: [
      'Total',
      '',
      '',
      '',
      totals.breakfast,
      totals.lunch,
      totals.dinner,
      totalTiffins,
      totals.billed,
      totals.paid,
      totals.billed - totals.paid,
    ],
  };
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Orders in a date range as a table report — clients render it to a PDF. */
export async function exportReport(query: ExportReportQuery): Promise<TableReportDTO> {
  const filter: Record<string, unknown> = { orderDate: { $gte: query.from, $lte: query.to } };
  if (query.mealType) filter.mealType = query.mealType;
  if (query.customerType) filter.customerTypeSnapshot = query.customerType;
  if (query.status) filter.status = query.status;

  const orders = await Order.find(filter).sort({ orderDate: 1, mealType: 1, customerNameSnapshot: 1 });
  const customers = await Customer.find({
    _id: { $in: [...new Set(orders.map((o) => String(o.customerId)))] },
  }).select('mobile');
  const mobileById = new Map(customers.map((c) => [c.id, c.mobile]));

  // Cancelled orders are listed (marked as such) but never counted or billed.
  const live = orders.filter((o) => o.active);
  const qty = live.reduce((s, o) => s + (o.quantity ?? 1), 0);
  const amount = live.reduce((s, o) => s + o.price, 0);
  const filters = [
    query.mealType ? cap(query.mealType) : null,
    query.customerType ? CUSTOMER_TYPE_LABELS[query.customerType] : null,
    query.status ? cap(query.status) : null,
  ].filter(Boolean);
  const period =
    query.from === query.to
      ? formatBusinessDate(query.from)
      : `${formatBusinessDate(query.from)} – ${formatBusinessDate(query.to)}`;

  return {
    title: 'Orders Report',
    periodLabel: filters.length > 0 ? `${period} · ${filters.join(' · ')}` : period,
    filename: `tiffino-orders-${query.from}-to-${query.to}`,
    summary: [
      { label: 'Orders', value: String(live.length) },
      { label: 'Tiffins / plates', value: qty.toLocaleString('en-IN') },
      { label: 'Amount', value: formatINR(amount) },
      { label: 'Cancelled', value: String(orders.length - live.length) },
    ],
    columns: [
      { label: 'Date' },
      { label: 'Meal' },
      { label: 'Customer' },
      { label: 'Mobile' },
      { label: 'Type' },
      { label: 'Qty', numeric: true },
      { label: 'Rate' },
      { label: 'Price (₹)', numeric: true },
      { label: 'Status' },
    ],
    rows: orders.map((o) => [
      formatBusinessDate(o.orderDate),
      cap(o.mealType),
      o.customerNameSnapshot,
      mobileById.get(String(o.customerId)) ?? '',
      CUSTOMER_TYPE_LABELS[o.customerTypeSnapshot as keyof typeof CUSTOMER_TYPE_LABELS] ??
        o.customerTypeSnapshot,
      o.quantity ?? 1,
      orderBreakdown({
        quantity: o.quantity ?? 1,
        unitPrice: o.unitPrice ?? o.price,
        specialQuantity: o.specialQuantity ?? 0,
        specialUnitPrice: o.specialUnitPrice ?? 0,
        items: orderItems(o),
      }),
      o.price,
      cap(o.status),
    ]),
    totalRow: ['Total (excl. cancelled)', '', '', '', '', qty, '', amount, ''],
  };
}
