import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  daysInMonth,
  guessExpenseCategory,
  previousRange,
  todayBusinessDate,
} from '@tiffino/shared';
import { Expense } from '../src/models/Expense';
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

const TODAY = todayBusinessDate();
/** The day the API compares TODAY against. */
const BEFORE = previousRange({ from: TODAY, to: TODAY }).from;

beforeAll(async () => {
  app = await setupTestDb();
  owner = await createOwner(app);
});
afterAll(teardownTestDb);

const post = (body: Record<string, unknown>) =>
  request(app).post('/api/expenses').set(auth(owner)).send({ notes: '', ...body });

describe('shared helpers', () => {
  it('guesses a category from the item name', () => {
    expect(guessExpenseCategory('Tamatar 5kg')).toBe('sabzi');
    expect(guessExpenseCategory('Sabzi mandi')).toBe('sabzi');
    expect(guessExpenseCategory('Atta 10kg')).toBe('kirana');
    expect(guessExpenseCategory('Milk')).toBe('dairy');
    expect(guessExpenseCategory('Gas cylinder')).toBe('gas');
    expect(guessExpenseCategory('Silver foil')).toBe('packaging'); // not "oil"
    expect(guessExpenseCategory('Petrol')).toBe('delivery');
    expect(guessExpenseCategory('Mixer repair')).toBe('maintenance');
    expect(guessExpenseCategory('Xyz')).toBe('other');
  });

  it('picks the comparison period', () => {
    // Any other range: the equally long stretch just before it.
    expect(previousRange({ from: '2026-12-10', to: '2026-12-16' })).toEqual({
      from: '2026-12-03',
      to: '2026-12-09',
    });
    // Month to date: the same days of the previous month.
    expect(previousRange({ from: '2026-12-01', to: '2026-12-29' })).toEqual({
      from: '2026-11-01',
      to: '2026-11-29',
    });
    // A whole month: the whole previous month.
    expect(previousRange({ from: '2027-03-01', to: '2027-03-31' })).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    });
  });
});

describe('expense categories, quantity & rate', () => {
  it('stores the chosen category and guesses one when it is left out', async () => {
    const chosen = await post({ expenseDate: TODAY, item: 'Misc', amount: 50, category: 'packaging' });
    expect(chosen.status).toBe(201);
    expect(chosen.body.data.category).toBe('packaging');

    const guessed = await post({ expenseDate: TODAY, item: 'Tamatar', amount: 800, quantity: 20, unit: 'kg' });
    expect(guessed.status).toBe(201);
    expect(guessed.body.data).toMatchObject({ category: 'sabzi', quantity: 20, unit: 'kg' });
  });

  it('needs quantity and unit together, and a known category', async () => {
    expect((await post({ expenseDate: TODAY, item: 'Aloo', amount: 100, quantity: 5 })).status).toBe(400);
    expect((await post({ expenseDate: TODAY, item: 'Aloo', amount: 100, unit: 'kg' })).status).toBe(400);
    expect((await post({ expenseDate: TODAY, item: 'Aloo', amount: 100, quantity: 0, unit: 'kg' })).status).toBe(400);
    expect((await post({ expenseDate: TODAY, item: 'Aloo', amount: 100, category: 'nope' })).status).toBe(400);
  });

  it('entries from before categories existed are categorised on read', async () => {
    const legacy = await Expense.collection.insertOne({
      expenseDate: TODAY,
      item: 'Doodh',
      amount: 60,
      notes: '',
      recordedByName: 'Old app',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const book = await request(app)
      .get(`/api/expenses/book?from=${TODAY}&to=${TODAY}`)
      .set(auth(owner));
    const item = book.body.data.days[0].items.find(
      (e: { id: string }) => e.id === String(legacy.insertedId),
    );
    expect(item).toMatchObject({ category: 'dairy', quantity: null, unit: null });
  });

  it('moves an expense to another category', async () => {
    const created = await post({ expenseDate: TODAY, item: 'Chai patti', amount: 90 });
    expect(created.body.data.category).toBe('kirana');
    const moved = await request(app)
      .patch(`/api/expenses/${created.body.data.id}/category`)
      .set(auth(owner))
      .send({ category: 'other' });
    expect(moved.status).toBe(200);
    expect(moved.body.data.category).toBe('other');

    const staff = await createStaff(app, ['expenses.view'], 'viewonly@test.local');
    const blocked = await request(app)
      .patch(`/api/expenses/${created.body.data.id}/category`)
      .set(auth(staff))
      .send({ category: 'sabzi' });
    expect(blocked.status).toBe(403);
  });
});

describe('where the money went', () => {
  it('splits spend by category, compares with before, and works out cost per plate', async () => {
    // Before: tamatar at ₹30/kg (10 kg = 300).
    expect(
      (await post({ expenseDate: BEFORE, item: 'tamatar', amount: 300, quantity: 10, unit: 'kg' })).status,
    ).toBe(201);
    // Two plates today: lunch 70 + dinner 80 = revenue 150.
    const c = await createCustomerVia(app, owner, { fullName: 'Insights', mobile: '9876500077' });
    for (const mealType of ['lunch', 'dinner']) {
      const res = await request(app)
        .post('/api/orders')
        .set(auth(owner))
        .send({ customerId: c.id, orderDate: TODAY, mealType });
      expect(res.status).toBe(201);
    }

    const res = await request(app)
      .get(`/api/expenses/insights?from=${TODAY}&to=${TODAY}`)
      .set(auth(owner));
    expect(res.status).toBe(200);
    const d = res.body.data;
    // Today so far: Misc 50 (packaging) · Tamatar 800 (sabzi) · Doodh 60 (dairy) · Chai patti 90 (other).
    expect(d).toMatchObject({
      from: TODAY,
      to: TODAY,
      previousFrom: BEFORE,
      previousTo: BEFORE,
      revenue: 150,
      totalCost: 1000,
      previousTotalCost: 300,
      plates: 2,
      costPerPlate: 500,
      revenuePerPlate: 75,
      foodCost: 860,
      foodCostPerPlate: 430,
    });
    expect(d.buckets.map((b: { key: string }) => b.key)).toEqual(['sabzi', 'other', 'dairy', 'packaging']);
    expect(d.buckets[0]).toMatchObject({
      key: 'sabzi',
      amount: 800,
      count: 1,
      previousAmount: 300,
      sharePercent: 80,
      changePercent: 166.7,
    });
    // Same item, different capitalisation: one row, with the rate change.
    expect(d.topItems[0]).toMatchObject({
      item: 'Tamatar',
      category: 'sabzi',
      amount: 800,
      quantity: 20,
      unit: 'kg',
      rate: 40,
      previousRate: 30,
      rateChangePercent: 33.3,
    });
  });

  it('accepts a named filter and is permission-gated', async () => {
    const res = await request(app).get('/api/expenses/insights?filter=this-month').set(auth(owner));
    expect(res.status).toBe(200);
    expect(res.body.data.to).toBe(TODAY);

    const staff = await createStaff(app, ['orders.view'], 'noinsights@test.local');
    expect((await request(app).get('/api/expenses/insights?filter=today').set(auth(staff))).status).toBe(403);
    expect((await request(app).get('/api/expenses/budgets').set(auth(staff))).status).toBe(403);
  });
});

describe('category budgets', () => {
  const put = (category: string, amount: number, actor: TestActor = owner) =>
    request(app).put(`/api/expenses/budgets/${category}`).set(auth(actor)).send({ amount });

  it('sets a budget and reports spend, status and month-end pace', async () => {
    // Sabzi spent this month: 800 today (+300 if BEFORE is in the same month).
    const sabziSpent = 800 + (BEFORE.slice(0, 7) === TODAY.slice(0, 7) ? 300 : 0);
    const res = await put('sabzi', 1000);
    expect(res.status).toBe(200);
    const sabzi = res.body.data.budgets.find((b: { category: string }) => b.category === 'sabzi');
    expect(sabzi).toMatchObject({
      budget: 1000,
      spent: sabziSpent,
      status: sabziSpent >= 1000 ? 'over' : 'warning',
      projected: Math.round((sabziSpent / Number(TODAY.slice(8))) * daysInMonth(TODAY.slice(0, 7))),
    });
    expect(res.body.data.month).toBe(TODAY.slice(0, 7));
    expect(res.body.data.totalBudget).toBe(1000);

    const roomy = await put('dairy', 5000);
    const dairy = roomy.body.data.budgets.find((b: { category: string }) => b.category === 'dairy');
    expect(dairy).toMatchObject({ budget: 5000, spent: 60, status: 'ok', percent: 1.2 });
    const none = roomy.body.data.budgets.find((b: { category: string }) => b.category === 'gas');
    expect(none).toMatchObject({ budget: null, status: 'none', percent: null });
  });

  it('updates in place, removes with 0, validates and enforces permissions', async () => {
    const changed = await put('sabzi', 100);
    expect(
      changed.body.data.budgets.find((b: { category: string }) => b.category === 'sabzi').status,
    ).toBe('over');

    const removed = await put('sabzi', 0);
    expect(
      removed.body.data.budgets.find((b: { category: string }) => b.category === 'sabzi').budget,
    ).toBeNull();
    expect(removed.body.data.totalBudget).toBe(5000);

    expect((await put('nope', 100)).status).toBe(400);
    expect((await put('sabzi', -5)).status).toBe(400);
    const staff = await createStaff(app, ['expenses.view'], 'nobudget@test.local');
    expect((await put('sabzi', 100, staff)).status).toBe(403);

    const past = await request(app).get('/api/expenses/budgets?month=2026-01').set(auth(owner));
    expect(past.status).toBe(200);
    const dairy = past.body.data.budgets.find((b: { category: string }) => b.category === 'dairy');
    expect(dairy).toMatchObject({ budget: 5000, spent: 0, projected: null });
  });
});
