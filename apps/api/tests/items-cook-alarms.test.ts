import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, formatAlarmTime, previousRange, todayBusinessDate } from '@tiffino/shared';
import {
  auth,
  createOwner,
  createStaff,
  setupTestDb,
  teardownTestDb,
  type TestActor,
} from './helpers';

let app: Express;
let owner: TestActor;
let viewer: TestActor;

const TODAY = todayBusinessDate();
const BEFORE = previousRange({ from: TODAY, to: TODAY }).from;

beforeAll(async () => {
  app = await setupTestDb();
  owner = await createOwner(app);
  viewer = await createStaff(app, ['expenses.view']);
});
afterAll(teardownTestDb);

const expense = (body: Record<string, unknown>) =>
  request(app).post('/api/expenses').set(auth(owner)).send({ notes: '', ...body });

describe('items', () => {
  beforeAll(async () => {
    await expense({ expenseDate: TODAY, item: 'Tamatar', amount: 400, quantity: 10, unit: 'kg' });
    await expense({ expenseDate: TODAY, item: ' tamatar ', amount: 200, quantity: 4, unit: 'kg' });
    await expense({ expenseDate: TODAY, item: 'Atta', amount: 400 });
    await expense({ expenseDate: BEFORE, item: 'Tamatar', amount: 300, quantity: 10, unit: 'kg' });
    await expense({ expenseDate: BEFORE, item: 'Paneer', amount: 250 });
  });

  it('lists every item with its share and change', async () => {
    const res = await request(app)
      .get('/api/expenses/items')
      .query({ from: TODAY, to: TODAY })
      .set(auth(viewer));
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(1000);
    const [first, second] = res.body.data.items;
    expect(first).toMatchObject({
      item: 'Tamatar',
      amount: 600,
      count: 2,
      quantity: 14,
      unit: 'kg',
      sharePercent: 60,
      previousAmount: 300,
      changePercent: 100,
      previousRate: 30,
    });
    expect(first.rate).toBeCloseTo(42.86, 1);
    expect(second).toMatchObject({ item: 'Atta', amount: 400, previousAmount: 0 });
    expect(res.body.data.items).toHaveLength(2);
  });

  it("gives one item's account with its purchases", async () => {
    const res = await request(app)
      .get('/api/expenses/items/detail')
      .query({ item: 'TAMATAR', from: TODAY, to: TODAY })
      .set(auth(viewer));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ item: 'Tamatar', amount: 600, previousAmount: 300 });
    expect(res.body.data.purchases).toHaveLength(2);
    expect(res.body.data.purchases[0]).toMatchObject({ unit: 'kg' });
  });

  it('still answers for an item bought only in the previous period', async () => {
    const res = await request(app)
      .get('/api/expenses/items/detail')
      .query({ item: 'paneer', from: TODAY, to: TODAY })
      .set(auth(owner));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ item: 'Paneer', amount: 0, previousAmount: 250 });
    expect(res.body.data.purchases).toEqual([]);
  });

  it('needs an item name and expense access', async () => {
    const noItem = await request(app)
      .get('/api/expenses/items/detail')
      .query({ from: TODAY, to: TODAY })
      .set(auth(owner));
    expect(noItem.status).toBe(400);
    const stranger = await createStaff(app, ['orders.view'], 'stranger@test.local');
    const res = await request(app)
      .get('/api/expenses/items')
      .query({ from: TODAY, to: TODAY })
      .set(auth(stranger));
    expect(res.status).toBe(403);
  });
});

describe('item list', () => {
  it('offers past items, and saved items with their category and unit', async () => {
    const before = await request(app).get('/api/expenses/catalog').set(auth(viewer));
    expect(before.status).toBe(200);
    const tamatar = before.body.data.find((i: { name: string }) => i.name === 'Tamatar');
    expect(tamatar).toMatchObject({ id: null, saved: false, unit: 'kg', timesBought: 3 });

    const saved = await request(app)
      .post('/api/expenses/catalog')
      .set(auth(owner))
      .send({ name: 'Pyaz', category: 'sabzi', unit: 'kg' });
    expect(saved.status).toBe(201);
    expect(saved.body.data).toMatchObject({ name: 'Pyaz', saved: true, unit: 'kg' });

    // Same name again updates instead of duplicating.
    const again = await request(app)
      .post('/api/expenses/catalog')
      .set(auth(owner))
      .send({ name: ' pyaz', category: 'kirana' });
    expect(again.body.data.id).toBe(saved.body.data.id);
    expect(again.body.data).toMatchObject({ category: 'kirana', unit: null });

    const list = await request(app).get('/api/expenses/catalog').set(auth(owner));
    expect(list.body.data.filter((i: { name: string }) => /pyaz/i.test(i.name))).toHaveLength(1);

    const denied = await request(app)
      .post('/api/expenses/catalog')
      .set(auth(viewer))
      .send({ name: 'Aloo', category: 'sabzi' });
    expect(denied.status).toBe(403);

    const removed = await request(app)
      .delete(`/api/expenses/catalog/${saved.body.data.id}`)
      .set(auth(owner));
    expect(removed.status).toBe(200);
    const gone = await request(app)
      .delete(`/api/expenses/catalog/${saved.body.data.id}`)
      .set(auth(owner));
    expect(gone.status).toBe(404);
  });
});

describe('cook account', () => {
  const mark = (date: string, status: string, dailyRate?: number) =>
    request(app)
      .post('/api/cook-ledger/attendance')
      .set(auth(owner))
      .send({ date, status, ...(dailyRate ? { dailyRate } : {}) });
  const entry = (entryDate: string, kind: string, amount: number) =>
    request(app).post('/api/cook-ledger').set(auth(owner)).send({ entryDate, kind, amount });

  it('works out what is still due, carrying the earlier balance in', async () => {
    const d1 = addDays(TODAY, -3);
    const d2 = addDays(TODAY, -2);
    const d3 = addDays(TODAY, -1);
    await mark(d1, 'worked', 500);
    await mark(d2, 'half-day', 250);
    await mark(d3, 'leave');
    await mark(TODAY, 'worked', 500);
    await entry(d1, 'paid', 300);
    await entry(TODAY, 'paid', 400);
    await entry(TODAY, 'return', 50);

    const all = await request(app).get('/api/cook-ledger/account').set(auth(viewer));
    expect(all.status).toBe(200);
    expect(all.body.data).toMatchObject({
      from: null,
      workedDays: 2,
      halfDays: 1,
      leaveDays: 1,
      earned: 1250,
      paid: 700,
      returned: 50,
      opening: 0,
      balance: 600,
    });

    const todayOnly = await request(app)
      .get('/api/cook-ledger/account')
      .query({ from: TODAY, to: TODAY })
      .set(auth(owner));
    expect(todayOnly.body.data).toMatchObject({
      workedDays: 1,
      earned: 500,
      paid: 400,
      returned: 50,
      opening: 450, // 750 earned − 300 paid before today
      balance: 600,
    });
  });

  it('shows an advance as a negative balance', async () => {
    await entry(TODAY, 'paid', 1000);
    const res = await request(app).get('/api/cook-ledger/account').set(auth(owner));
    expect(res.body.data.balance).toBe(-400);
  });
});

describe('alarms', () => {
  it('formats the time', () => {
    expect(formatAlarmTime('07:05')).toBe('7:05 AM');
    expect(formatAlarmTime('00:30')).toBe('12:30 AM');
    expect(formatAlarmTime('12:00')).toBe('12:00 PM');
    expect(formatAlarmTime('18:45')).toBe('6:45 PM');
  });

  it('are owner-only', async () => {
    const list = await request(app).get('/api/alarms').set(auth(viewer));
    expect(list.status).toBe(403);
    const create = await request(app)
      .post('/api/alarms')
      .set(auth(viewer))
      .send({ title: 'Poster', time: '09:00', repeat: 'daily' });
    expect(create.status).toBe(403);
  });

  it('creates, updates, switches off and deletes', async () => {
    const daily = await request(app)
      .post('/api/alarms')
      .set(auth(owner))
      .send({ title: 'WhatsApp poster', time: '09:00', repeat: 'daily', weekdays: [1, 2] });
    expect(daily.status).toBe(201);
    expect(daily.body.data).toMatchObject({
      title: 'WhatsApp poster',
      time: '09:00',
      repeat: 'daily',
      date: null,
      weekdays: [], // weekdays only belong to a weekly alarm
      enabled: true,
    });

    const weekly = await request(app)
      .post('/api/alarms')
      .set(auth(owner))
      .send({ title: 'Mandi', time: '06:30', repeat: 'weekly', weekdays: [5, 1, 5] });
    expect(weekly.body.data.weekdays).toEqual([1, 5]);

    const list = await request(app).get('/api/alarms').set(auth(owner));
    expect(list.body.data.map((a: { title: string }) => a.title)).toEqual([
      'Mandi',
      'WhatsApp poster',
    ]);

    const off = await request(app)
      .put(`/api/alarms/${daily.body.data.id}`)
      .set(auth(owner))
      .send({ title: 'WhatsApp poster', time: '10:15', repeat: 'once', date: TODAY, enabled: false });
    expect(off.status).toBe(200);
    expect(off.body.data).toMatchObject({ time: '10:15', repeat: 'once', date: TODAY, enabled: false });

    const removed = await request(app).delete(`/api/alarms/${weekly.body.data.id}`).set(auth(owner));
    expect(removed.status).toBe(200);
    const gone = await request(app).delete(`/api/alarms/${weekly.body.data.id}`).set(auth(owner));
    expect(gone.status).toBe(404);
  });

  it('rejects incomplete alarms', async () => {
    const send = (body: Record<string, unknown>) =>
      request(app).post('/api/alarms').set(auth(owner)).send(body);
    expect((await send({ title: 'x', time: '9:00', repeat: 'daily' })).status).toBe(400);
    expect((await send({ title: 'x', time: '09:00', repeat: 'once' })).status).toBe(400);
    expect((await send({ title: 'x', time: '09:00', repeat: 'weekly' })).status).toBe(400);
    expect((await send({ title: '', time: '09:00', repeat: 'daily' })).status).toBe(400);
  });
});
