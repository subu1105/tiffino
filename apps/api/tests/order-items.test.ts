import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orderBreakdown, orderLineTotal, todayBusinessDate } from '@tiffino/shared';
import {
  auth,
  createCustomerVia,
  createOwner,
  createStaff,
  setupTestDb,
  teardownTestDb,
  type TestActor,
} from './helpers';

let app: Express;
let owner: TestActor;
let orderId: string;

const TODAY = todayBusinessDate();

beforeAll(async () => {
  app = await setupTestDb();
  owner = await createOwner(app);
  const customer = await createCustomerVia(app, owner, { lunchPrice: 110 });
  const booked = await request(app)
    .post('/api/orders')
    .set(auth(owner))
    .send({ customerId: customer.id, orderDate: TODAY, mealType: 'lunch', quantity: 10 });
  expect(booked.status).toBe(201);
  expect(booked.body.data).toMatchObject({ price: 1100, items: [] });
  orderId = booked.body.data.id;
});
afterAll(teardownTestDb);

const putItems = (items: unknown[], actor: TestActor = owner) =>
  request(app).put(`/api/orders/${orderId}/items`).set(auth(actor)).send({ items });

describe('shared pricing', () => {
  const order = {
    quantity: 10,
    unitPrice: 110,
    items: [
      { kind: 'thali' as const, name: '', quantity: 1, unitPrice: 140 },
      { kind: 'thali' as const, name: 'Mini', quantity: 1, unitPrice: 80 },
      { kind: 'extra' as const, name: 'Roti', quantity: 2, unitPrice: 10 },
    ],
  };
  it('adds other-rate thalis inside the quantity and extras on top', () => {
    expect(orderLineTotal(order)).toBe(8 * 110 + 140 + 80 + 20);
    expect(orderBreakdown(order)).toBe('8 × ₹110 + 1 × ₹140 + 1 Mini × ₹80 + 2 Roti × ₹10');
  });
  it('is unchanged for an order without custom lines', () => {
    expect(orderLineTotal({ quantity: 2, unitPrice: 70, specialQuantity: 1, specialUnitPrice: 120 })).toBe(190);
    expect(orderBreakdown({ quantity: 2, unitPrice: 70 })).toBe('2 × ₹70');
  });
});

describe('order items', () => {
  it('prices 10 thalis with one at ₹140, one at ₹80 and an extra roti', async () => {
    const res = await putItems([
      { kind: 'thali', name: '', quantity: 1, unitPrice: 140 },
      { kind: 'thali', name: 'Mini thali', quantity: 1, unitPrice: 80 },
      { kind: 'extra', name: 'Roti', quantity: 1, unitPrice: 10 },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.data.quantity).toBe(10);
    expect(res.body.data.price).toBe(8 * 110 + 140 + 80 + 10); // 1110
    expect(res.body.data.items).toHaveLength(3);
  });

  it('flows into the day revenue and the kitchen list', async () => {
    const pnl = await request(app)
      .get('/api/expenses/profit-loss')
      .query({ from: TODAY, to: TODAY })
      .set(auth(owner));
    expect(pnl.body.data.revenue).toBe(1110);

    const kitchen = await request(app)
      .get('/api/orders/kitchen-list')
      .query({ date: TODAY, mealType: 'lunch' })
      .set(auth(owner));
    expect(kitchen.status).toBe(200);
    expect(kitchen.body.data.totalTiffins).toBe(10);
    expect(kitchen.body.data.locations[0].items[0].itemLabels).toEqual([
      '1 ₹140 thali',
      '1 Mini thali',
      '1 Roti',
    ]);
  });

  it('keeps other-rate thalis within the quantity', async () => {
    const tooMany = await putItems([{ kind: 'thali', name: '', quantity: 11, unitPrice: 140 }]);
    expect(tooMany.status).toBe(400);

    // 2 thali lines are on the order: the quantity cannot drop below them…
    const shrink = await request(app)
      .patch(`/api/orders/${orderId}/quantity`)
      .set(auth(owner))
      .send({ quantity: 1 });
    expect(shrink.status).toBe(400);
    // …and special thalis share the same room.
    const special = await request(app)
      .patch(`/api/orders/${orderId}/special`)
      .set(auth(owner))
      .send({ specialQuantity: 9, specialUnitPrice: 150 });
    expect(special.status).toBe(400);
  });

  it('re-prices when the quantity or usual rate changes', async () => {
    const qty = await request(app)
      .patch(`/api/orders/${orderId}/quantity`)
      .set(auth(owner))
      .send({ quantity: 12 });
    expect(qty.body.data.price).toBe(10 * 110 + 140 + 80 + 10);
    const price = await request(app)
      .patch(`/api/orders/${orderId}/price`)
      .set(auth(owner))
      .send({ unitPrice: 100 });
    expect(price.body.data.price).toBe(10 * 100 + 140 + 80 + 10);
  });

  it('validates lines and permission, and clears with an empty list', async () => {
    expect((await putItems([{ kind: 'extra', name: '', quantity: 1, unitPrice: 10 }])).status).toBe(400);
    expect((await putItems([{ kind: 'extra', name: 'Roti', quantity: 0, unitPrice: 10 }])).status).toBe(400);
    expect((await putItems([{ kind: 'snack', name: 'Roti', quantity: 1, unitPrice: 10 }])).status).toBe(400);

    const staff = await createStaff(app, ['orders.book', 'orders.view']);
    expect((await putItems([], staff)).status).toBe(403);

    const cleared = await putItems([]);
    expect(cleared.status).toBe(200);
    expect(cleared.body.data).toMatchObject({ items: [], price: 12 * 100 });
  });
});
