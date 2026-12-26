import {
  addMonths,
  createFixedCostSchema,
  fixedCostChargedIn,
  fixedCostPeriodLabel,
  formatBusinessMonth,
  formatINR,
  perDayShare,
  todayBusinessDate,
  type FixedCostDTO,
} from '@tiffino/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useConfirmSheet } from '@/components/confirm-sheet';
import { errorMessage } from '@/components/error-state';
import { addFixedCost, deleteFixedCost, fetchFixedCosts, stopFixedCost } from '@/lib/queries';
import { useToast } from '@/providers/toast';

const SUGGESTIONS = ['Room rent', 'Gas cylinder', 'Electricity bill'];

/** Monthly fixed costs (room rent, cylinder…). Profit & loss spreads each one
 *  over the days of its month. */
export function FixedCostsSection({ canRecord }: { canRecord: boolean }) {
  const toast = useToast();
  const sheet = useConfirmSheet();
  const queryClient = useQueryClient();
  const thisMonth = todayBusinessDate().slice(0, 7);

  const query = useQuery({ queryKey: ['expenses', 'fixed-costs'], queryFn: fetchFixedCosts });
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['expenses'] });
    queryClient.invalidateQueries({ queryKey: ['profit-loss'] });
  };

  const [addOpen, setAddOpen] = useState(false);
  const [item, setItem] = useState('');
  const [amount, setAmount] = useState('');
  const [month, setMonth] = useState(thisMonth);
  const [recurring, setRecurring] = useState(false);
  const [formError, setFormError] = useState('');

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsed = createFixedCostSchema.safeParse({
        item: item.trim(),
        amount: amount.trim() === '' ? NaN : Number(amount),
        month,
        recurring,
      });
      if (!parsed.success) {
        const first = parsed.error.issues[0];
        throw new Error(
          first?.path[0] === 'amount' ? 'Enter a whole-rupee amount' : (first?.message ?? 'Check the form'),
        );
      }
      return addFixedCost(parsed.data);
    },
    onSuccess: (c) => {
      invalidate();
      toast.show(
        `${c.item} — ${formatINR(c.amount)} · about ${formatINR(perDayShare(c.amount, c.month))} per day.`,
        'success',
      );
      setItem('');
      setAmount('');
      setRecurring(false);
      setFormError('');
      setAddOpen(false);
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : errorMessage(err)),
  });

  const onPressCost = async (c: FixedCostDTO) => {
    if (!canRecord) return;
    const canStop = c.recurring && !c.endMonth;
    const endMonth = c.month > thisMonth ? c.month : thisMonth;
    const items = [
      ...(canStop
        ? [
            {
              label: 'Stop repeating',
              caption: `${formatBusinessMonth(endMonth)} becomes the last month`,
            },
          ]
        : []),
      { label: 'Delete', caption: 'Removes it from every month', tone: 'danger' as const },
    ];
    const choice = await sheet.actions(
      c.item,
      `${formatINR(c.amount)} per month · ${fixedCostPeriodLabel(c)}`,
      items,
    );
    if (choice === null) return;
    try {
      if (canStop && choice === 0) {
        await stopFixedCost(c.id, endMonth);
        toast.show(`${c.item} stops after ${formatBusinessMonth(endMonth)}.`, 'success');
      } else {
        const ok = await sheet.confirm({
          title: 'Delete this fixed cost?',
          message: `${c.item} · ${formatINR(c.amount)}. It is removed from profit & loss for every month.`,
          confirmLabel: 'Delete',
          tone: 'danger',
        });
        if (!ok) return;
        await deleteFixedCost(c.id);
        toast.show('Fixed cost deleted.', 'success');
      }
      invalidate();
    } catch (err) {
      toast.show(errorMessage(err), 'error');
    }
  };

  const costs = query.data ?? [];
  const thisMonthTotal = costs
    .filter((c) => fixedCostChargedIn(c, thisMonth))
    .reduce((s, c) => s + c.amount, 0);
  const amountNumber = Number(amount);

  return (
    <View className="mx-4 mt-4 rounded-2xl bg-white p-4">
      <View className="flex-row items-center justify-between">
        <View className="mr-2 flex-1">
          <Text className="text-[11px] font-extrabold uppercase tracking-wider text-charcoal/50">
            Monthly fixed costs
          </Text>
          <Text className="mt-0.5 text-xs text-charcoal/55">
            {formatBusinessMonth(thisMonth)}: {formatINR(thisMonthTotal)}
            {thisMonthTotal > 0
              ? ` · about ${formatINR(perDayShare(thisMonthTotal, thisMonth))} per day`
              : ''}
          </Text>
        </View>
        {canRecord ? (
          <Pressable
            onPress={() => {
              setFormError('');
              setAddOpen(true);
            }}
            accessibilityRole="button"
            className="min-h-[40px] justify-center rounded-xl bg-forest-50 px-3.5 active:bg-forest-100">
            <Text className="text-xs font-extrabold text-forest-800">+ ADD</Text>
          </Pressable>
        ) : null}
      </View>

      {query.isLoading ? (
        <ActivityIndicator className="my-4" color="#1b4332" />
      ) : query.isError ? (
        <Pressable onPress={() => query.refetch()} accessibilityRole="button" className="py-3">
          <Text className="text-sm text-danger">Could not load fixed costs. Tap to retry.</Text>
        </Pressable>
      ) : costs.length === 0 ? (
        <Text className="mt-3 text-sm text-charcoal/50">
          Add room rent or the month&apos;s gas cylinder — profit & loss counts them day by day.
        </Text>
      ) : (
        costs.map((c) => (
          <Pressable
            key={c.id}
            onPress={() => onPressCost(c)}
            disabled={!canRecord}
            accessibilityRole="button"
            className="mt-2.5 min-h-[48px] flex-row items-center border-t border-cream pt-2.5">
            <View className="mr-2 flex-1">
              <Text className="text-sm font-bold text-charcoal" numberOfLines={1}>
                {c.item}
              </Text>
              <Text className="mt-0.5 text-xs text-charcoal/55" numberOfLines={1}>
                {fixedCostPeriodLabel(c)} · about{' '}
                {formatINR(
                  perDayShare(c.amount, fixedCostChargedIn(c, thisMonth) ? thisMonth : c.month),
                )}
                /day
              </Text>
            </View>
            <Text className="text-sm font-extrabold text-charcoal">{formatINR(c.amount)}</Text>
          </Pressable>
        ))
      )}

      {/* Add sheet */}
      <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
        <KeyboardAvoidingView behavior="padding" className="flex-1">
          <Pressable className="flex-1 bg-charcoal/50" accessibilityLabel="Close" onPress={() => setAddOpen(false)} />
          <View className="rounded-t-3xl bg-cream px-5 pb-10 pt-3">
            <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-charcoal/15" />
            <Text className="text-lg font-extrabold text-forest-800">Add monthly fixed cost</Text>

            <TextInput
              value={item}
              onChangeText={setItem}
              placeholder="What for — e.g. Room rent"
              placeholderTextColor="#2B2D2F55"
              className="mt-3 min-h-[52px] rounded-2xl bg-white px-4 text-base text-charcoal"
            />
            <View className="mt-2 flex-row flex-wrap" style={{ gap: 8 }}>
              {SUGGESTIONS.map((s) => (
                <Pressable
                  key={s}
                  onPress={() => setItem(s)}
                  accessibilityRole="button"
                  className="min-h-[36px] justify-center rounded-full bg-forest-50 px-3 active:bg-forest-100">
                  <Text className="text-xs font-bold text-forest-800">{s}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={amount}
              onChangeText={setAmount}
              placeholder="Amount for the month (₹)"
              placeholderTextColor="#2B2D2F55"
              keyboardType="number-pad"
              className="mt-2.5 min-h-[52px] rounded-2xl bg-white px-4 text-base text-charcoal"
            />

            {/* Month stepper */}
            <View className="mt-2.5 min-h-[52px] flex-row items-center justify-between rounded-2xl bg-white px-2">
              <Pressable
                onPress={() => setMonth((m) => addMonths(m, -1))}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                className="h-11 w-11 items-center justify-center rounded-xl active:bg-cream">
                <Text className="text-xl font-bold text-forest-800">‹</Text>
              </Pressable>
              <View className="items-center">
                <Text className="text-[10px] font-bold uppercase tracking-wider text-charcoal/45">Month</Text>
                <Text className="text-sm font-bold text-charcoal">{formatBusinessMonth(month)}</Text>
              </View>
              <Pressable
                onPress={() => setMonth((m) => addMonths(m, 1))}
                accessibilityRole="button"
                accessibilityLabel="Next month"
                className="h-11 w-11 items-center justify-center rounded-xl active:bg-cream">
                <Text className="text-xl font-bold text-forest-800">›</Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => setRecurring((r) => !r)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: recurring }}
              className="mt-2.5 min-h-[52px] flex-row items-center rounded-2xl bg-white px-4 py-2.5">
              <View
                className={`mr-3 h-6 w-6 items-center justify-center rounded-md border-2 ${
                  recurring ? 'border-forest-700 bg-forest-700' : 'border-charcoal/30'
                }`}>
                {recurring ? <Text className="text-xs font-extrabold text-white">✓</Text> : null}
              </View>
              <View className="flex-1">
                <Text className="text-sm font-bold text-charcoal">Repeat every month</Text>
                <Text className="text-[11px] text-charcoal/50">
                  On for rent. Off for a cylinder — add one each time you use one.
                </Text>
              </View>
            </Pressable>

            {amountNumber > 0 ? (
              <Text className="mt-2 text-xs text-forest-800">
                About {formatINR(perDayShare(amountNumber, month))} per day is added to the expenses
                of {formatBusinessMonth(month)}.
              </Text>
            ) : null}
            {formError ? (
              <Text className="mt-1.5 text-xs font-semibold text-danger">{formError}</Text>
            ) : null}

            <Pressable
              onPress={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              accessibilityRole="button"
              className="mt-4 min-h-[50px] items-center justify-center rounded-2xl bg-flame-500 active:bg-flame-600">
              <Text className="text-sm font-extrabold text-white">
                {saveMutation.isPending ? 'SAVING…' : 'SAVE'}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
