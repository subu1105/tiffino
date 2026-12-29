import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_UNITS,
  expenseRate,
  formatBusinessDate,
  formatExpenseQuantity,
  formatINR,
  guessExpenseCategory,
  rangeForFilter,
  todayBusinessDate,
  type DateRange,
  type ExpenseCategory,
  type ExpenseDTO,
  type ExpenseUnit,
} from '@tiffino/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import { CalendarSheet } from '@/components/calendar-sheet';
import { Chip } from '@/components/chip';
import { useConfirmSheet } from '@/components/confirm-sheet';
import { EmptyState } from '@/components/empty-state';
import { ErrorState, errorMessage } from '@/components/error-state';
import { LoadingList } from '@/components/loading-list';
import { PeriodSheet } from '@/components/period-sheet';
import { PrimaryButton } from '@/components/primary-button';
import { Screen } from '@/components/screen';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';
import { PdfReadySheet } from '@/components/pdf-ready-sheet';
import {
  addExpense,
  deleteExpense,
  fetchExpenseBook,
  fetchExpenseBudgets,
  fetchExpenseCatalog,
  fetchExpensesTable,
  updateExpenseCategory,
} from '@/lib/queries';
import { prepareTableReportFile } from '@/lib/statement-pdf';
import { useCan } from '@/providers/auth';
import { useToast } from '@/providers/toast';

type RangeKey = 'this-week' | 'this-month' | 'custom';

/** The kharcha book: every day's expense items with totals, plus fast entry. */
export default function ExpensesScreen() {
  const can = useCan();
  const toast = useToast();
  const sheet = useConfirmSheet();
  const queryClient = useQueryClient();
  const router = useRouter();
  const today = todayBusinessDate();

  const [rangeKey, setRangeKey] = useState<RangeKey>('this-week');
  useRefreshOnFocus(['expenses']);
  const [customRange, setCustomRange] = useState<DateRange>({ from: today, to: today });
  const [customOpen, setCustomOpen] = useState(false);
  const range: DateRange =
    rangeKey === 'custom' ? customRange : rangeForFilter(rangeKey);

  const bookQuery = useQuery({
    queryKey: ['expenses', 'book', range.from, range.to],
    queryFn: () => fetchExpenseBook(range.from, range.to),
    enabled: can('expenses.view'),
  });

  /* ---------------- add-expense sheet ---------------- */

  const [addOpen, setAddOpen] = useState(false);
  const [expenseDate, setExpenseDate] = useState(today);
  const [item, setItem] = useState('');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  // Until a chip is tapped the category follows the item name ("Tamatar" → Sabzi).
  const [pickedCategory, setPickedCategory] = useState<ExpenseCategory | null>(null);
  const category = pickedCategory ?? guessExpenseCategory(item);
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<ExpenseUnit>('kg');
  const quantityNumber = quantity.trim() === '' ? null : Number(quantity.replace(',', '.'));
  const ratePreview =
    quantityNumber && quantityNumber > 0 && Number(amount) > 0
      ? expenseRate(Number(amount), quantityNumber)
      : null;
  const [pickingDate, setPickingDate] = useState(false);
  const [formError, setFormError] = useState('');

  // The item list: tap one to fill the name, category and unit.
  const catalogQuery = useQuery({
    queryKey: ['expenses', 'catalog'],
    queryFn: fetchExpenseCatalog,
    enabled: can('expenses.record') && addOpen,
  });
  const itemNeedle = item.trim().toLowerCase();
  const suggestions = (catalogQuery.data ?? [])
    .filter((c) => c.name.toLowerCase() !== itemNeedle && c.name.toLowerCase().includes(itemNeedle))
    .slice(0, 10);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['expenses'] });
    queryClient.invalidateQueries({ queryKey: ['profit-loss'] });
  };

  const saveMutation = useMutation({
    mutationFn: (keepOpen: boolean) => {
      const amountNumber = amount.trim() === '' ? NaN : Number(amount);
      if (!item.trim() || Number.isNaN(amountNumber) || amountNumber < 1) {
        setFormError('Both an item name and a whole-rupee amount are required.');
        throw new Error('validation');
      }
      if (quantityNumber !== null && !(quantityNumber > 0)) {
        setFormError('Quantity must be a number more than 0 — or leave it empty.');
        throw new Error('validation');
      }
      setFormError('');
      return addExpense({
        expenseDate,
        item: item.trim(),
        amount: amountNumber,
        notes: notes.trim(),
        category,
        ...(quantityNumber !== null ? { quantity: quantityNumber, unit } : {}),
      }).then((e) => ({ e, keepOpen }));
    },
    onSuccess: ({ e, keepOpen }) => {
      invalidate();
      toast.show(`${e.item} — ${formatINR(e.amount)} added.`, 'success');
      setItem('');
      setAmount('');
      setNotes('');
      setQuantity('');
      setPickedCategory(null);
      if (!keepOpen) setAddOpen(false);
      void warnIfOverBudget(e.category);
    },
    onError: (err) => {
      if (err instanceof Error && err.message === 'validation') return;
      toast.show(errorMessage(err), 'error');
    },
  });

  /** After a save: say so when that category's monthly budget is nearly or fully used. */
  const warnIfOverBudget = async (saved: ExpenseCategory) => {
    try {
      const { budgets } = await queryClient.fetchQuery({
        queryKey: ['expenses', 'budgets'],
        queryFn: fetchExpenseBudgets,
        staleTime: 0,
      });
      const b = budgets.find((x) => x.category === saved);
      if (!b || b.budget === null || (b.status !== 'warning' && b.status !== 'over')) return;
      toast.show(
        b.status === 'over'
          ? `${EXPENSE_CATEGORY_LABELS[saved]} budget crossed: ${formatINR(b.spent)} of ${formatINR(b.budget)} this month.`
          : `${EXPENSE_CATEGORY_LABELS[saved]} budget ${Math.round(b.percent ?? 0)}% used: ${formatINR(b.spent)} of ${formatINR(b.budget)}.`,
        b.status === 'over' ? 'error' : 'info',
      );
    } catch {
      // The expense is saved; a failed budget check is not worth an error.
    }
  };

  /** Tap a row: open the item's account, or move it to another category. */
  const changeCategory = (e: ExpenseDTO) => {
    void (async () => {
      const others = can('expenses.record') ? EXPENSE_CATEGORIES.filter((c) => c !== e.category) : [];
      const choice = await sheet.actions(
        e.item,
        `${formatINR(e.amount)} · in ${EXPENSE_CATEGORY_LABELS[e.category]}`,
        [
          { label: `📈  See what ${e.item} costs` },
          ...others.map((c) => ({
            label: `Move to ${EXPENSE_CATEGORY_ICONS[c]} ${EXPENSE_CATEGORY_LABELS[c]}`,
          })),
        ],
      );
      if (choice === null) return;
      if (choice === 0) {
        router.push({ pathname: '/expense-items/detail', params: { item: e.item } });
        return;
      }
      const next = others[choice - 1];
      if (!next) return;
      try {
        await updateExpenseCategory(e.id, next);
        invalidate();
        toast.show(`${e.item} moved to ${EXPENSE_CATEGORY_LABELS[next]}.`, 'success');
      } catch (err) {
        toast.show(errorMessage(err), 'error');
      }
    })();
  };

  const confirmDelete = (id: string, label: string, value: number) => {
    void (async () => {
      const ok = await sheet.confirm({
        title: 'Delete this expense?',
        message: `${label} · ${formatINR(value)}`,
        cancelLabel: 'Keep it',
        confirmLabel: 'Delete',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await deleteExpense(id);
        invalidate();
        toast.show('Expense deleted.', 'success');
      } catch (err) {
        toast.show(errorMessage(err), 'error');
      }
    })();
  };

  const [exporting, setExporting] = useState(false);
  const [pdfSheet, setPdfSheet] = useState<Awaited<ReturnType<typeof prepareTableReportFile>> | null>(
    null,
  );
  const exportPdf = () => {
    void (async () => {
      setExporting(true);
      try {
        setPdfSheet(await prepareTableReportFile(await fetchExpensesTable(range.from, range.to)));
      } catch (err) {
        toast.show(`PDF export failed — ${errorMessage(err)}`, 'error');
      } finally {
        setExporting(false);
      }
    })();
  };

  if (!can('expenses.view')) {
    return (
      <Screen title="Expense book">
        <EmptyState title="No expense access" message="Ask the owner for expense permission." />
      </Screen>
    );
  }

  const days = bookQuery.data?.days ?? [];

  return (
    <Screen
      title="Expense book"
      subtitle={`${formatBusinessDate(range.from)} – ${formatBusinessDate(range.to)}`}>
      {/* Range chips + PDF — one slim row */}
      <View className="mt-2 flex-row items-center px-4" style={{ gap: 8 }}>
        <Chip label="Week" selected={rangeKey === 'this-week'} onPress={() => setRangeKey('this-week')} />
        <Chip label="Month" selected={rangeKey === 'this-month'} onPress={() => setRangeKey('this-month')} />
        <Chip label="Custom" selected={rangeKey === 'custom'} onPress={() => setCustomOpen(true)} />
        <View className="flex-1" />
        <Pressable
          onPress={exportPdf}
          disabled={exporting}
          accessibilityRole="button"
          accessibilityLabel="Download PDF"
          className="min-h-[36px] items-center justify-center rounded-full bg-forest-800 px-3 active:opacity-90">
          <Text className="text-xs font-extrabold text-cream">{exporting ? '…' : '⬇ PDF'}</Text>
        </Pressable>
      </View>

      {can('expenses.record') ? (
        <View className="mx-4 mt-2">
          <PrimaryButton
            label="+ ADD EXPENSE"
            variant="flame"
            compact
            onPress={() => {
              setExpenseDate(today);
              setAddOpen(true);
            }}
          />
        </View>
      ) : null}

      {/* Door to the analysis: category split, budgets, cost per thali */}
      <Pressable
        onPress={() => router.push('/expense-insights')}
        accessibilityRole="button"
        className="mx-4 mt-2 min-h-[44px] flex-row items-center justify-between rounded-2xl bg-white px-4 active:bg-forest-50">
        <Text className="text-sm font-bold text-forest-800">📊 Where is the money going?</Text>
        <Text className="text-lg text-charcoal/30">›</Text>
      </Pressable>
      <View className="mx-4 mt-2 flex-row" style={{ gap: 8 }}>
        <Pressable
          onPress={() => router.push('/expense-items')}
          accessibilityRole="button"
          className="min-h-[44px] flex-1 items-center justify-center rounded-2xl bg-white px-3 active:bg-forest-50">
          <Text className="text-sm font-bold text-forest-800">📈 Item-wise spend</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/item-list')}
          accessibilityRole="button"
          className="min-h-[44px] flex-1 items-center justify-center rounded-2xl bg-white px-3 active:bg-forest-50">
          <Text className="text-sm font-bold text-forest-800">🧾 My items</Text>
        </Pressable>
      </View>

      {/* The book */}
      {bookQuery.isLoading ? (
        <View className="mt-4">
          <LoadingList rows={5} rowHeight={96} />
        </View>
      ) : bookQuery.isError ? (
        <ErrorState error={bookQuery.error} onRetry={() => bookQuery.refetch()} />
      ) : (
        <FlatList
          data={days}
          keyExtractor={(d) => d.date}
          contentContainerStyle={{ paddingTop: 10, paddingBottom: 60 }}
          refreshControl={
            <RefreshControl
              refreshing={bookQuery.isRefetching}
              onRefresh={() => {
                bookQuery.refetch();
              }}
              tintColor="#1b4332"
            />
          }
          ListEmptyComponent={
            <EmptyState
              title="No expenses in this range"
              message="Add today's expenses with the button above."
            />
          }
          renderItem={({ item: day }) => (
            <View className="mx-4 mb-3 overflow-hidden rounded-2xl bg-white">
              <View className="flex-row items-center justify-between bg-forest-50 px-4 py-1.5">
                <Text className="text-sm font-extrabold text-forest-800">
                  {formatBusinessDate(day.date)}
                </Text>
                <Text className="text-sm font-extrabold text-forest-800">
                  {formatINR(day.total)}
                </Text>
              </View>
              {day.items.map((e, idx) => (
                <View
                  key={e.id}
                  className={`flex-row items-center px-4 py-1.5 ${idx > 0 ? 'border-t border-cream' : ''}`}>
                  <Pressable
                    onPress={() => changeCategory(e)}
                    accessibilityRole="button"
                    accessibilityLabel={`${e.item}, ${EXPENSE_CATEGORY_LABELS[e.category]}. Options`}
                    className="mr-2 min-h-[40px] flex-1 justify-center">
                    <Text className="text-sm font-semibold text-charcoal" numberOfLines={1}>
                      {e.item}
                    </Text>
                    <Text className="mt-0.5 text-xs text-charcoal/50" numberOfLines={1}>
                      {[
                        `${EXPENSE_CATEGORY_ICONS[e.category]} ${EXPENSE_CATEGORY_LABELS[e.category]}`,
                        formatExpenseQuantity(e),
                        e.notes,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </Pressable>
                  <Text className="mr-2 text-sm font-bold text-charcoal">{formatINR(e.amount)}</Text>
                  {can('expenses.record') ? (
                    <Pressable
                      onPress={() => confirmDelete(e.id, e.item, e.amount)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${e.item}`}
                      className="h-9 w-9 items-center justify-center rounded-lg active:bg-danger/10">
                      <Text className="text-sm text-danger">🗑</Text>
                    </Pressable>
                  ) : null}
                </View>
              ))}
            </View>
          )}
        />
      )}

      {/* Sticky total: one slim line just above the footer, follows the filter */}
      {bookQuery.data ? (
        <View
          className="absolute bottom-2 left-4 right-4 flex-row items-center justify-between rounded-xl bg-forest-800 px-3.5 py-2"
          style={{
            shadowColor: '#0b2118',
            shadowOpacity: 0.25,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 4 },
            elevation: 6,
          }}>
          <Text className="text-[11px] font-bold uppercase tracking-wider text-forest-200">
            {rangeKey === 'this-week'
              ? 'Week'
              : rangeKey === 'this-month'
                ? 'Month'
                : 'Custom'}{' '}
            · {bookQuery.data.days.reduce((s, d) => s + d.items.length, 0)} items
          </Text>
          <Text className="text-base font-extrabold text-cream">
            {formatINR(bookQuery.data.grandTotal)}
          </Text>
        </View>
      ) : null}

      {/* Custom range picker */}
      <PeriodSheet
        visible={customOpen}
        title="Expense book range"
        confirmLabel="Show expenses"
        onPick={(_label, f, t) => {
          if (f && t) {
            setCustomRange({ from: f, to: t });
            setRangeKey('custom');
          }
        }}
        onClose={() => setCustomOpen(false)}
      />

      {/* Add-expense sheet */}
      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <KeyboardAvoidingView behavior="padding" className="flex-1">
          <Pressable className="flex-1 bg-charcoal/50" accessibilityLabel="Close" onPress={() => setAddOpen(false)} />
          <ScrollView
            className="rounded-t-3xl bg-cream"
            style={{ flexGrow: 0, maxHeight: '88%' }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, paddingTop: 12 }}
            keyboardShouldPersistTaps="handled">
            <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-charcoal/15" />
            <Text className="text-lg font-extrabold text-forest-800">Add expense</Text>

            <Pressable
              onPress={() => setPickingDate(true)}
              accessibilityRole="button"
              className="mt-3 min-h-[52px] justify-center rounded-2xl bg-white px-4">
              <Text className="text-[10px] font-bold uppercase tracking-wider text-charcoal/45">Date</Text>
              <Text className="mt-0.5 text-sm font-bold text-charcoal">
                {formatBusinessDate(expenseDate)}
              </Text>
            </Pressable>

            <TextInput
              value={item}
              onChangeText={setItem}
              placeholder="Item — e.g. Tamatar, Gas, Atta…"
              placeholderTextColor="#2B2D2F55"
              className="mt-2.5 min-h-[52px] rounded-2xl bg-white px-4 text-base text-charcoal"
            />

            {/* Item list — one tap fills the name, category and unit */}
            {suggestions.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                className="mt-2"
                contentContainerStyle={{ gap: 6, paddingRight: 8 }}>
                {suggestions.map((c) => (
                  <Pressable
                    key={c.name}
                    onPress={() => {
                      setItem(c.name);
                      setPickedCategory(c.category);
                      if (c.unit) setUnit(c.unit);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Use ${c.name}`}
                    className="min-h-[36px] justify-center rounded-full border border-flame-200 bg-flame-50 px-3 active:bg-flame-100">
                    <Text className="text-xs font-bold text-flame-800">
                      {EXPENSE_CATEGORY_ICONS[c.category]} {c.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            ) : null}
            <Pressable
              onPress={() => {
                setAddOpen(false);
                router.push('/item-list');
              }}
              hitSlop={6}
              accessibilityRole="button"
              className="mt-1.5 self-start">
              <Text className="text-xs font-bold text-forest-600">+ Add / manage my items ›</Text>
            </Pressable>

            {/* Category — pre-picked from the item name, one tap to change */}
            <Text className="mt-2.5 text-[10px] font-bold uppercase tracking-wider text-charcoal/45">
              Category{pickedCategory === null && item.trim() ? ' — picked from the item name' : ''}
            </Text>
            <View className="mt-1.5 flex-row flex-wrap" style={{ gap: 6 }}>
              {EXPENSE_CATEGORIES.map((c) => {
                const selected = c === category;
                return (
                  <Pressable
                    key={c}
                    onPress={() => setPickedCategory(c)}
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className={`min-h-[36px] justify-center rounded-full border px-3 ${
                      selected ? 'border-forest-800 bg-forest-800' : 'border-forest-100 bg-white'
                    }`}>
                    <Text className={`text-xs font-bold ${selected ? 'text-cream' : 'text-charcoal/75'}`}>
                      {EXPENSE_CATEGORY_ICONS[c]} {EXPENSE_CATEGORY_LABELS[c]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="Amount (₹)"
              placeholderTextColor="#2B2D2F55"
              keyboardType="number-pad"
              className="mt-2.5 min-h-[52px] rounded-2xl bg-white px-4 text-base text-charcoal"
            />

            {/* How much was bought — optional, gives the rate per unit */}
            <View className="mt-2.5 flex-row items-center" style={{ gap: 8 }}>
              <TextInput
                value={quantity}
                onChangeText={setQuantity}
                placeholder="Quantity (optional)"
                placeholderTextColor="#2B2D2F55"
                keyboardType="decimal-pad"
                className="min-h-[52px] flex-1 rounded-2xl bg-white px-4 text-base text-charcoal"
              />
              {ratePreview !== null ? (
                <Text className="text-xs font-bold text-forest-800">
                  = ₹{ratePreview.toLocaleString('en-IN')}/{unit}
                </Text>
              ) : null}
            </View>
            {quantity.trim() !== '' ? (
              <View className="mt-1.5 flex-row flex-wrap" style={{ gap: 6 }}>
                {EXPENSE_UNITS.map((u) => (
                  <Pressable
                    key={u}
                    onPress={() => setUnit(u)}
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityState={{ selected: u === unit }}
                    className={`min-h-[36px] min-w-[44px] items-center justify-center rounded-full border px-3 ${
                      u === unit ? 'border-flame-500 bg-flame-500' : 'border-forest-100 bg-white'
                    }`}>
                    <Text className={`text-xs font-bold ${u === unit ? 'text-white' : 'text-charcoal/75'}`}>
                      {u}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Notes (optional)"
              placeholderTextColor="#2B2D2F55"
              className="mt-2.5 min-h-[52px] rounded-2xl bg-white px-4 text-base text-charcoal"
            />
            {formError ? (
              <Text className="mt-1.5 text-xs font-semibold text-danger">{formError}</Text>
            ) : null}

            <View className="mt-4 flex-row" style={{ gap: 10 }}>
              <Pressable
                onPress={() => saveMutation.mutate(true)}
                disabled={saveMutation.isPending}
                accessibilityRole="button"
                className="min-h-[50px] flex-1 items-center justify-center rounded-2xl bg-white active:bg-forest-50">
                <Text className="text-sm font-bold text-forest-700">SAVE + ADD MORE</Text>
              </Pressable>
              <Pressable
                onPress={() => saveMutation.mutate(false)}
                disabled={saveMutation.isPending}
                accessibilityRole="button"
                className="min-h-[50px] flex-1 items-center justify-center rounded-2xl bg-flame-500 active:bg-flame-600">
                <Text className="text-sm font-extrabold text-white">
                  {saveMutation.isPending ? 'SAVING…' : 'SAVE'}
                </Text>
              </Pressable>
            </View>

            <CalendarSheet
              visible={pickingDate}
              value={expenseDate}
              title="Expense date"
              onClose={() => setPickingDate(false)}
              onPick={(d) => {
                setPickingDate(false);
                setExpenseDate(d);
              }}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <PdfReadySheet
        ready={pdfSheet?.ready ?? null}
        title="Expenses PDF ready ✓"
        subtitle={pdfSheet?.subtitle}
        lines={pdfSheet?.lines}
        onClose={() => setPdfSheet(null)}
      />
    </Screen>
  );
}
