import { z } from 'zod';
import { CUSTOMER_TYPES, MAX_ORDER_QUANTITY, MEAL_TYPES, ORDER_STATUSES } from '../constants';
import { businessDateSchema, objectIdSchema, paginationQuerySchema } from './common';

const priceOverrideSchema = z.number().int().min(0).max(10000);

export const createOrderSchema = z
  .object({
    customerId: objectIdSchema,
    orderDate: businessDateSchema,
    mealType: z.enum(MEAL_TYPES),
    /** How many tiffins/plates (same customer, same meal). Default 1. */
    quantity: z.number().int().min(1).max(MAX_ORDER_QUANTITY).default(1),
    /** PER-TIFFIN price. Requires orders.overridePrice; otherwise rejected. */
    priceOverride: priceOverrideSchema.optional(),
  })
  .strict();

export const updateOrderQuantitySchema = z
  .object({ quantity: z.number().int().min(1).max(MAX_ORDER_QUANTITY) })
  .strict();
/** Change the PER-TIFFIN price of an existing booking (e.g. the customer took
 *  the ₹120 thali instead of their usual ₹70 one). Requires orders.overridePrice. */
export const updateOrderPriceSchema = z.object({ unitPrice: priceOverrideSchema }).strict();
export type UpdateOrderPriceInput = z.infer<typeof updateOrderPriceSchema>;
/** Mark some of a booking's tiffins as a SPECIAL thali at its own price — e.g.
 *  of 2 tiffins, 1 is the usual ₹70 and 1 is the ₹120 special. 0 clears it. */
export const updateOrderSpecialSchema = z
  .object({
    specialQuantity: z.number().int().min(0).max(MAX_ORDER_QUANTITY),
    specialUnitPrice: priceOverrideSchema.default(0),
  })
  .strict();
export type UpdateOrderSpecialInput = z.infer<typeof updateOrderSpecialSchema>;
/** Custom lines on one booking, typed in by hand:
 *  - `thali`: some of the booking's tiffins at another rate (of 10 thalis, one
 *    is ₹140 and one is ₹80) — counted INSIDE the order's quantity.
 *  - `extra`: something on top of the tiffins (1 extra roti at ₹10). */
export const ORDER_ITEM_KINDS = ['thali', 'extra'] as const;
export type OrderItemKind = (typeof ORDER_ITEM_KINDS)[number];
export const MAX_ORDER_ITEMS = 20;
export const MAX_ORDER_ITEM_QUANTITY = 500;

export const orderItemSchema = z
  .object({
    kind: z.enum(ORDER_ITEM_KINDS),
    /** Free text ("Roti", "Paneer thali"); may be empty for a thali line. */
    name: z.string().trim().max(40).default(''),
    quantity: z.number().int().min(1).max(MAX_ORDER_ITEM_QUANTITY),
    /** Rupees for ONE of them. */
    unitPrice: priceOverrideSchema,
  })
  .strict()
  .refine((v) => v.kind !== 'extra' || v.name.length > 0, {
    message: 'Name the extra item',
    path: ['name'],
  });
export type OrderItemInput = z.infer<typeof orderItemSchema>;

/** Replace ALL custom lines of a booking; [] clears them. */
export const updateOrderItemsSchema = z
  .object({ items: z.array(orderItemSchema).max(MAX_ORDER_ITEMS) })
  .strict();
export type UpdateOrderItemsInput = z.infer<typeof updateOrderItemsSchema>;

/** A message for the cook about THIS booking only (e.g. "aaj 5 roti extra").
 *  '' clears it. The customer's standing add-on is separate. */
export const updateOrderNoteSchema = z.object({ note: z.string().trim().max(200) }).strict();
export type UpdateOrderNoteInput = z.infer<typeof updateOrderNoteSchema>;
export type UpdateOrderQuantityInput = z.infer<typeof updateOrderQuantitySchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const bulkBookSchema = z
  .object({
    orderDate: businessDateSchema,
    mealType: z.enum(MEAL_TYPES),
    mode: z.enum(['all-regular', 'selected']),
    customerIds: z.array(objectIdSchema).min(1).max(500).optional(),
  })
  .strict()
  .refine((v) => v.mode !== 'selected' || (v.customerIds && v.customerIds.length > 0), {
    message: 'customerIds is required when mode is "selected"',
    path: ['customerIds'],
  });
export type BulkBookInput = z.infer<typeof bulkBookSchema>;

/** Forward transitions only; cancellation has its own endpoint. */
export const updateOrderStatusSchema = z
  .object({ status: z.enum(['prepared', 'delivered']) })
  .strict();
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;

export const cancelOrderSchema = z
  .object({ reason: z.string().trim().max(200).default('') })
  .strict();
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;

export const ordersListQuerySchema = paginationQuerySchema.extend({
  date: businessDateSchema.optional(),
  from: businessDateSchema.optional(),
  to: businessDateSchema.optional(),
  mealType: z.enum(MEAL_TYPES).optional(),
  status: z.enum(ORDER_STATUSES).optional(),
  customerId: objectIdSchema.optional(),
  customerType: z.enum(CUSTOMER_TYPES).optional(),
});
export type OrdersListQuery = z.infer<typeof ordersListQuerySchema>;

export const bookingSheetQuerySchema = z.object({
  date: businessDateSchema,
  q: z.string().trim().max(80).optional(),
});
export type BookingSheetQuery = z.infer<typeof bookingSheetQuerySchema>;

/** The cook's list for one meal: tiffins grouped by delivery location. */
export const kitchenListQuerySchema = z.object({
  date: businessDateSchema,
  mealType: z.enum(MEAL_TYPES),
});
export type KitchenListQuery = z.infer<typeof kitchenListQuerySchema>;
