import { Types } from 'mongoose';
import type {
  BookingSheetRowDTO,
  BulkBookInput,
  BulkBookResultDTO,
  CreateOrderInput,
  KitchenListDTO,
  MealType,
  OrderDTO,
  OrdersListQuery,
  Permission,
  UpdateOrderStatusInput,
} from '@tiffino/shared';
import {
  ORDER_STATUS_TRANSITIONS,
  compareLocations,
  locationForMeal,
  orderItemLabel,
  orderLineTotal,
  type UpdateOrderItemsInput,
} from '@tiffino/shared';
import type { AuthUser } from '../../middleware/authenticate';
import { Customer } from '../../models/Customer';
import { Order, type OrderDoc } from '../../models/Order';
import { ApiError } from '../../utils/ApiError';
import { writeAudit } from '../../utils/audit';
import { orderItems, serializeOrder } from '../../utils/serialize';

/** The one place an order's total is computed (shared with the apps). */
function lineTotal(o: OrderDoc): number {
  return orderLineTotal({
    unitPrice: o.unitPrice,
    quantity: o.quantity ?? 1,
    specialQuantity: o.specialQuantity ?? 0,
    specialUnitPrice: o.specialUnitPrice ?? 0,
    items: orderItems(o),
  });
}

/** Tiffins of the order billed at another rate through custom thali lines. */
function thaliLineCount(o: OrderDoc): number {
  return orderItems(o)
    .filter((i) => i.kind === 'thali')
    .reduce((sum, i) => sum + i.quantity, 0);
}

function can(actor: AuthUser, permission: Permission): boolean {
  return actor.role === 'owner' || actor.permissions.includes(permission);
}

/** Book one meal for one customer. The price is snapshotted here and never
 *  changes afterwards, whatever happens to the customer's rates. */
export async function bookOrder(input: CreateOrderInput, actor: AuthUser): Promise<OrderDTO> {
  const customer = await Customer.findById(input.customerId);
  if (!customer) throw ApiError.notFound('Customer not found');
  if (customer.status !== 'active') {
    throw new ApiError(409, 'CUSTOMER_INACTIVE', `${customer.fullName} is deactivated — reactivate them before booking`);
  }

  if (input.priceOverride !== undefined && !can(actor, 'orders.overridePrice')) {
    throw ApiError.forbidden('You are not allowed to override prices', {
      required: 'orders.overridePrice',
    });
  }

  const defaultPrice =
    input.mealType === 'breakfast'
      ? (customer.breakfastPrice ?? 0)
      : input.mealType === 'lunch'
        ? customer.lunchPrice
        : customer.dinnerPrice;
  if (input.mealType === 'breakfast' && defaultPrice <= 0 && input.priceOverride === undefined) {
    throw ApiError.badRequest(
      `Set ${customer.fullName}'s breakfast price first (Customers → Update prices)`,
    );
  }
  const unitPrice = input.priceOverride ?? defaultPrice;
  const quantity = input.quantity ?? 1;

  // A concurrent duplicate insert loses on the partial unique index (E11000),
  // which the central error handler maps to 409 DUPLICATE_BOOKING.
  const order = await Order.create({
    customerId: customer._id,
    orderDate: input.orderDate,
    mealType: input.mealType,
    customerTypeSnapshot: customer.type,
    customerNameSnapshot: customer.fullName,
    price: unitPrice * quantity,
    unitPrice,
    quantity,
    priceOverridden: input.priceOverride !== undefined && input.priceOverride !== defaultPrice,
    status: 'booked',
    active: true,
    createdBy: actor.id,
    updatedBy: actor.id,
  });

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: order.priceOverridden ? 'order.price_overridden' : 'order.booked',
    entity: 'order',
    entityId: order.id,
    after: {
      customer: customer.fullName,
      orderDate: order.orderDate,
      mealType: order.mealType,
      quantity: order.quantity,
      price: order.price,
    },
  });
  return serializeOrder(order, { customerMobile: customer.mobile });
}

/** Bulk booking: all active regular customers, or an explicit selection.
 *  Already-booked and inactive customers are skipped and reported, never errors. */
export async function bulkBook(input: BulkBookInput, actor: AuthUser): Promise<BulkBookResultDTO> {
  const skippedCustomers: BulkBookResultDTO['skippedCustomers'] = [];

  let targets;
  if (input.mode === 'all-regular') {
    targets = await Customer.find({ type: 'regular', status: 'active' });
  } else {
    const selected = await Customer.find({ _id: { $in: input.customerIds } });
    targets = selected.filter((c) => c.status === 'active');
    for (const c of selected.filter((c) => c.status !== 'active')) {
      skippedCustomers.push({ id: c.id, fullName: c.fullName, reason: 'inactive' });
    }
  }
  // Breakfast without a configured price would book ₹0 — skip and report instead.
  if (input.mealType === 'breakfast') {
    for (const c of targets.filter((c) => (c.breakfastPrice ?? 0) <= 0)) {
      skippedCustomers.push({ id: c.id, fullName: c.fullName, reason: 'no-price' });
    }
    targets = targets.filter((c) => (c.breakfastPrice ?? 0) > 0);
  }

  const existing = await Order.find({
    orderDate: input.orderDate,
    mealType: input.mealType,
    active: true,
    customerId: { $in: targets.map((c) => c._id) },
  }).select('customerId');
  const alreadyBooked = new Set(existing.map((o) => String(o.customerId)));

  const toBook = targets.filter((c) => !alreadyBooked.has(c.id));
  for (const c of targets.filter((c) => alreadyBooked.has(c.id))) {
    skippedCustomers.push({ id: c.id, fullName: c.fullName, reason: 'already-booked' });
  }

  let booked = 0;
  if (toBook.length > 0) {
    const docs = toBook.map((c) => {
      const unitPrice =
        input.mealType === 'breakfast'
          ? (c.breakfastPrice ?? 0)
          : input.mealType === 'lunch'
            ? c.lunchPrice
            : c.dinnerPrice;
      return {
      customerId: c._id,
      orderDate: input.orderDate,
      mealType: input.mealType,
      customerTypeSnapshot: c.type,
      customerNameSnapshot: c.fullName,
      price: unitPrice,
      unitPrice,
      quantity: 1,
      priceOverridden: false,
      status: 'booked' as const,
      active: true,
      createdBy: actor.id,
      updatedBy: actor.id,
      };
    });
    try {
      const inserted = await Order.insertMany(docs, { ordered: false });
      booked = inserted.length;
    } catch (err: unknown) {
      // ordered:false keeps inserting past duplicates (booking races); count what landed.
      const bulkErr = err as { insertedDocs?: unknown[]; writeErrors?: { index: number }[] };
      booked = bulkErr.insertedDocs?.length ?? 0;
      const failedIdx = new Set((bulkErr.writeErrors ?? []).map((w) => w.index));
      for (const idx of failedIdx) {
        const c = toBook[idx];
        if (c) skippedCustomers.push({ id: c.id, fullName: c.fullName, reason: 'already-booked' });
      }
    }
  }

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'order.bulk_booked',
    entity: 'order',
    meta: {
      orderDate: input.orderDate,
      mealType: input.mealType,
      mode: input.mode,
      booked,
      skipped: skippedCustomers.length,
    },
  });

  return { booked, skipped: skippedCustomers.length, skippedCustomers };
}

export async function listOrders(query: OrdersListQuery): Promise<{
  orders: OrderDTO[];
  total: number;
}> {
  const filter: Record<string, unknown> = {};
  if (query.date) filter.orderDate = query.date;
  else if (query.from || query.to) {
    filter.orderDate = {
      ...(query.from ? { $gte: query.from } : {}),
      ...(query.to ? { $lte: query.to } : {}),
    };
  }
  if (query.mealType) filter.mealType = query.mealType;
  if (query.status) filter.status = query.status;
  if (query.customerId) filter.customerId = new Types.ObjectId(query.customerId);
  if (query.customerType) filter.customerTypeSnapshot = query.customerType;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ orderDate: -1, createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate<{ customerId: { _id: Types.ObjectId; mobile?: string } }>('customerId', 'mobile'),
    Order.countDocuments(filter),
  ]);

  return {
    orders: orders.map((o) => {
      const populated = o.customerId as unknown as { _id: Types.ObjectId; mobile?: string } | null;
      const dto = serializeOrder(o as never, { customerMobile: populated?.mobile });
      dto.customerId = String(populated?._id ?? o.customerId);
      return dto;
    }),
    total,
  };
}

export async function getOrder(id: string): Promise<OrderDTO> {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  return serializeOrder(order);
}

/** Forward transitions only: booked → prepared → delivered (booked → delivered allowed). */
export async function updateOrderStatus(
  id: string,
  input: UpdateOrderStatusInput,
  actor: AuthUser,
): Promise<OrderDTO> {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (!order.active) {
    throw new ApiError(409, 'ORDER_NOT_ACTIVE', 'This order was cancelled and can no longer change status');
  }
  const allowed = ORDER_STATUS_TRANSITIONS[order.status as keyof typeof ORDER_STATUS_TRANSITIONS];
  if (!allowed.includes(input.status)) {
    throw new ApiError(
      409,
      'INVALID_STATUS_TRANSITION',
      `Cannot move an order from "${order.status}" to "${input.status}"`,
    );
  }

  const before = order.status;
  order.status = input.status;
  order.updatedBy = new Types.ObjectId(actor.id);
  await order.save();

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'order.status_changed',
    entity: 'order',
    entityId: order.id,
    before: { status: before },
    after: { status: order.status },
  });
  return serializeOrder(order);
}

/** Change how many tiffins this booking is for. The line total stays
 *  unitPrice × quantity, so every revenue figure updates automatically. */
export async function updateOrderQuantity(
  id: string,
  quantity: number,
  actor: AuthUser,
): Promise<OrderDTO> {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (!order.active) {
    throw new ApiError(409, 'ORDER_NOT_ACTIVE', 'This order was cancelled');
  }
  if (order.status === 'delivered') {
    throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'A delivered order can no longer change');
  }

  const before = { quantity: order.quantity ?? 1, price: order.price };
  // Legacy rows predate unitPrice — derive it once from the stored total.
  const unitPrice = order.unitPrice ?? Math.round(order.price / (order.quantity ?? 1));
  const otherRate = (order.specialQuantity ?? 0) + thaliLineCount(order);
  if (quantity < otherRate) {
    throw ApiError.badRequest(
      `This order has ${otherRate} thali(s) at another rate — reduce or remove them first`,
    );
  }
  order.unitPrice = unitPrice;
  order.quantity = quantity;
  order.price = lineTotal(order);
  order.updatedBy = new Types.ObjectId(actor.id);
  await order.save();

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'order.quantity_changed',
    entity: 'order',
    entityId: order.id,
    before,
    after: { quantity: order.quantity, price: order.price },
  });
  return serializeOrder(order);
}

/** Change the per-tiffin price of ONE booking — e.g. a ₹70 customer took the
 *  ₹120 thali that day. The customer's usual rates are untouched. Allowed on
 *  delivered orders too, since the special thali is often noticed afterwards. */
export async function updateOrderPrice(
  id: string,
  unitPrice: number,
  actor: AuthUser,
): Promise<OrderDTO> {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (!order.active) {
    throw new ApiError(409, 'ORDER_NOT_ACTIVE', 'This order was cancelled');
  }

  const quantity = order.quantity ?? 1;
  const before = { unitPrice: order.unitPrice ?? Math.round(order.price / quantity), price: order.price };

  const customer = await Customer.findById(order.customerId);
  const usualPrice = !customer
    ? null
    : order.mealType === 'breakfast'
      ? (customer.breakfastPrice ?? 0)
      : order.mealType === 'lunch'
        ? customer.lunchPrice
        : customer.dinnerPrice;

  order.unitPrice = unitPrice;
  order.quantity = quantity;
  order.price = lineTotal(order);
  order.priceOverridden = unitPrice !== usualPrice;
  order.updatedBy = new Types.ObjectId(actor.id);
  await order.save();

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'order.price_changed',
    entity: 'order',
    entityId: order.id,
    before,
    after: { unitPrice: order.unitPrice, price: order.price },
  });
  return serializeOrder(order);
}

/** Mark some of this booking's tiffins as special thalis at their own price
 *  (the rest stay at the usual rate). specialQuantity 0 clears it. Allowed on
 *  delivered orders, like a price change. */
export async function updateOrderSpecial(
  id: string,
  input: { specialQuantity: number; specialUnitPrice: number },
  actor: AuthUser,
): Promise<OrderDTO> {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (!order.active) {
    throw new ApiError(409, 'ORDER_NOT_ACTIVE', 'This order was cancelled');
  }
  const quantity = order.quantity ?? 1;
  if (input.specialQuantity + thaliLineCount(order) > quantity) {
    throw ApiError.badRequest(
      `Only ${quantity} tiffin(s) in this order — increase the quantity first`,
    );
  }

  const before = {
    specialQuantity: order.specialQuantity ?? 0,
    specialUnitPrice: order.specialUnitPrice ?? 0,
    price: order.price,
  };
  order.unitPrice = order.unitPrice ?? Math.round(order.price / quantity);
  order.quantity = quantity;
  order.specialQuantity = input.specialQuantity;
  order.specialUnitPrice = input.specialQuantity > 0 ? input.specialUnitPrice : 0;
  order.price = lineTotal(order);
  order.updatedBy = new Types.ObjectId(actor.id);
  await order.save();

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'order.special_changed',
    entity: 'order',
    entityId: order.id,
    before,
    after: {
      specialQuantity: order.specialQuantity,
      specialUnitPrice: order.specialUnitPrice,
      price: order.price,
    },
  });
  return serializeOrder(order);
}

/** Replace the booking's custom lines: other-rate thalis (inside the quantity)
 *  and extras on top (roti…). [] clears them. Allowed on delivered orders,
 *  like a price change — extras are often noticed afterwards. */
export async function updateOrderItems(
  id: string,
  input: UpdateOrderItemsInput,
  actor: AuthUser,
): Promise<OrderDTO> {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (!order.active) {
    throw new ApiError(409, 'ORDER_NOT_ACTIVE', 'This order was cancelled');
  }
  const quantity = order.quantity ?? 1;
  const thalis = input.items.filter((i) => i.kind === 'thali').reduce((s, i) => s + i.quantity, 0);
  if (thalis + (order.specialQuantity ?? 0) > quantity) {
    throw ApiError.badRequest(
      `Only ${quantity} tiffin(s) in this order — increase the quantity first`,
    );
  }

  const before = { items: orderItems(order), price: order.price };
  order.unitPrice = order.unitPrice ?? Math.round(order.price / quantity);
  order.quantity = quantity;
  order.set('items', input.items);
  order.price = lineTotal(order);
  order.updatedBy = new Types.ObjectId(actor.id);
  await order.save();

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'order.items_changed',
    entity: 'order',
    entityId: order.id,
    before,
    after: { items: orderItems(order), price: order.price },
  });
  return serializeOrder(order);
}

/** A message for the cook about this one booking (e.g. "aaj 5 roti extra").
 *  It appears on that day's kitchen list; '' clears it. */
export async function updateOrderNote(id: string, note: string, actor: AuthUser): Promise<OrderDTO> {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (!order.active) {
    throw new ApiError(409, 'ORDER_NOT_ACTIVE', 'This order was cancelled');
  }
  const before = order.note ?? '';
  order.note = note;
  order.updatedBy = new Types.ObjectId(actor.id);
  await order.save();

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'order.note_changed',
    entity: 'order',
    entityId: order.id,
    before: { note: before },
    after: { note },
  });
  return serializeOrder(order);
}

/** Cancelling frees the (customer, date, meal) slot for rebooking and removes
 *  the order from every revenue figure, while keeping it in history. */
export async function cancelOrder(id: string, reason: string, actor: AuthUser): Promise<OrderDTO> {
  const order = await Order.findById(id);
  if (!order) throw ApiError.notFound('Order not found');
  if (order.status === 'cancelled') {
    throw new ApiError(409, 'ORDER_ALREADY_CANCELLED', 'This order is already cancelled');
  }
  if (order.status === 'delivered') {
    throw new ApiError(409, 'INVALID_STATUS_TRANSITION', 'A delivered order cannot be cancelled');
  }

  const before = order.status;
  order.status = 'cancelled';
  order.active = false;
  order.cancelledAt = new Date();
  order.cancelledBy = new Types.ObjectId(actor.id);
  order.cancellationReason = reason;
  order.updatedBy = new Types.ObjectId(actor.id);
  await order.save();

  writeAudit({
    actorId: actor.id,
    actorName: actor.fullName,
    action: 'order.cancelled',
    entity: 'order',
    entityId: order.id,
    before: { status: before },
    after: { status: 'cancelled', reason },
  });
  return serializeOrder(order);
}

/** The Daily Orders screen: every active customer with their lunch/dinner
 *  bookings for one date, in a single response. */
export async function bookingSheet(date: string, q?: string): Promise<BookingSheetRowDTO[]> {
  const customerFilter: Record<string, unknown> = { status: 'active' };
  if (q) {
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    customerFilter.$or = [
      { fullName: { $regex: safe, $options: 'i' } },
      { mobile: { $regex: safe } },
      { location: { $regex: safe, $options: 'i' } },
      { breakfastLocation: { $regex: safe, $options: 'i' } },
      { dinnerLocation: { $regex: safe, $options: 'i' } },
    ];
  }

  // Names A→Z; the client groups them by the location of the meal it shows
  // (a customer's lunch and dinner can go to different places).
  const customers = await Customer.find(customerFilter).sort({ fullName: 1 });
  const orders = await Order.find({
    orderDate: date,
    active: true,
    customerId: { $in: customers.map((c) => c._id) },
  });

  const byCustomer = new Map<
    string,
    { breakfast: OrderDTO | null; lunch: OrderDTO | null; dinner: OrderDTO | null }
  >();
  for (const o of orders) {
    const key = String(o.customerId);
    const entry = byCustomer.get(key) ?? { breakfast: null, lunch: null, dinner: null };
    entry[o.mealType as 'breakfast' | 'lunch' | 'dinner'] = serializeOrder(o);
    byCustomer.set(key, entry);
  }

  return customers.map((c) => ({
    customer: {
      id: c.id,
      fullName: c.fullName,
      mobile: c.mobile,
      type: c.type as BookingSheetRowDTO['customer']['type'],
      location: c.location ?? '',
      breakfastLocation: c.breakfastLocation ?? '',
      dinnerLocation: c.dinnerLocation ?? '',
      cookNote: c.cookNote ?? '',
      breakfastPrice: c.breakfastPrice ?? 0,
      lunchPrice: c.lunchPrice,
      dinnerPrice: c.dinnerPrice,
    },
    breakfast: byCustomer.get(c.id)?.breakfast ?? null,
    lunch: byCustomer.get(c.id)?.lunch ?? null,
    dinner: byCustomer.get(c.id)?.dinner ?? null,
  }));
}

/** The cook's list for one meal: active orders grouped by the customer's
 *  delivery location, with special-thali counts and standing add-ons. */
export async function kitchenList(date: string, mealType: MealType): Promise<KitchenListDTO> {
  const orders = await Order.find({ orderDate: date, mealType, active: true }).sort({
    customerNameSnapshot: 1,
  });
  const customers = await Customer.find({
    _id: { $in: orders.map((o) => o.customerId) },
  }).select('location breakfastLocation dinnerLocation cookNote');
  const customerById = new Map(customers.map((c) => [c.id, c]));

  // Group case-insensitively so "22 godam" and "22 Godam" are one location.
  const groups = new Map<string, KitchenListDTO['locations'][number]>();
  for (const o of orders) {
    const c = customerById.get(String(o.customerId));
    const location = c ? locationForMeal(c, mealType) : '';
    const key = location.toLowerCase();
    const group = groups.get(key) ?? { location, tiffins: 0, items: [] };
    const quantity = o.quantity ?? 1;
    group.tiffins += quantity;
    group.items.push({
      customerId: String(o.customerId),
      customerName: o.customerNameSnapshot,
      quantity,
      specialQuantity: o.specialQuantity ?? 0,
      itemLabels: orderItems(o).map(orderItemLabel),
      cookNote: c?.cookNote ?? '',
      orderNote: o.note ?? '',
    });
    groups.set(key, group);
  }

  const locations = [...groups.values()].sort((a, b) => compareLocations(a.location, b.location));
  return {
    date,
    mealType,
    totalTiffins: locations.reduce((s, l) => s + l.tiffins, 0),
    locations,
  };
}
