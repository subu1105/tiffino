import {
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_LABELS,
  expenseRate,
  formatBusinessDate,
  formatChange,
  formatINR,
  formatPercent,
  todayBusinessDate,
  type DateRange,
  type ExpenseItemDetailDTO,
} from '@tiffino/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';

import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { LoadingList } from '@/components/loading-list';
import { PeriodSheet } from '@/components/period-sheet';
import { Screen } from '@/components/screen';
import { resolveExpenseRange, shortRange, type ExpenseRangeKey } from '@/lib/expense-range';
import { fetchExpenseItemDetail } from '@/lib/queries';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';
import { useCan } from '@/providers/auth';

function Cell({ label, value, caption }: { label: string; value: string; caption?: string }) {
  return (
    <View className="flex-1 rounded-xl bg-cream p-3">
      <Text className="text-[10px] font-bold uppercase tracking-wider text-charcoal/50">{label}</Text>
      <Text className="mt-1 text-base font-extrabold text-charcoal" numberOfLines={1}>
        {value}
      </Text>
      {caption ? (
        <Text className="mt-0.5 text-[11px] text-charcoal/55" numberOfLines={1}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

function Purchases({ data }: { data: ExpenseItemDetailDTO }) {
  return (
    <View className="mx-4 mt-4 rounded-2xl bg-white p-4">
      <Text className="text-[11px] font-extrabold uppercase tracking-wider text-charcoal/50">
        Every purchase — newest first
      </Text>
      {data.purchases.map((p, idx) => {
        const rate = expenseRate(p.amount, p.quantity);
        return (
          <View
            key={p.id}
            className={`flex-row items-center py-2.5 ${idx > 0 ? 'border-t border-cream' : 'mt-1'}`}>
            <View className="mr-2 flex-1">
              <Text className="text-sm font-bold text-charcoal">{formatBusinessDate(p.expenseDate)}</Text>
              <Text className="mt-0.5 text-[11px] text-charcoal/55" numberOfLines={1}>
                {[
                  p.quantity !== null && p.unit ? `${p.quantity} ${p.unit}` : 'No quantity',
                  rate !== null && p.unit ? `₹${rate.toLocaleString('en-IN')}/${p.unit}` : '',
                  p.notes,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <Text className="text-sm font-extrabold text-charcoal">{formatINR(p.amount)}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** One item's account: what it cost, how that moved, its rate and every purchase. */
export default function ExpenseItemDetailScreen() {
  const can = useCan();
  const params = useLocalSearchParams<{ item?: string; from?: string; to?: string }>();
  const item = params.item ?? '';
  const today = todayBusinessDate();
  const passed: DateRange | null = params.from && params.to ? { from: params.from, to: params.to } : null;
  const [rangeKey, setRangeKey] = useState<ExpenseRangeKey>(passed ? 'custom' : 'this-month');
  const [customRange, setCustomRange] = useState<DateRange | null>(passed);
  const [customOpen, setCustomOpen] = useState(false);
  useRefreshOnFocus(['expenses']);

  const range = resolveExpenseRange(rangeKey, customRange);
  const query = useQuery({
    queryKey: ['expenses', 'item', item, range.from, range.to],
    queryFn: () => fetchExpenseItemDetail(item, range.from, range.to),
    enabled: can('expenses.view') && item !== '',
  });

  if (!can('expenses.view') || item === '') {
    return (
      <Screen title="Item account">
        <EmptyState
          title={item === '' ? 'No item chosen' : 'No expense access'}
          message={item === '' ? 'Open an item from the All items list.' : 'Ask the owner for expense permission.'}
        />
      </Screen>
    );
  }

  const data = query.data;
  const before = data ? shortRange(data.previousFrom, data.previousTo) : '';

  return (
    <Screen
      title={data?.item ?? item}
      subtitle={`${formatBusinessDate(range.from)} – ${formatBusinessDate(range.to)}`}>
      <View className="mt-2 flex-row flex-wrap px-4" style={{ gap: 8 }}>
        <Chip label="Week" selected={rangeKey === 'this-week'} onPress={() => setRangeKey('this-week')} />
        <Chip label="Month" selected={rangeKey === 'this-month'} onPress={() => setRangeKey('this-month')} />
        <Chip label="Last month" selected={rangeKey === 'last-month'} onPress={() => setRangeKey('last-month')} />
        <Chip label="Custom" selected={rangeKey === 'custom'} onPress={() => setCustomOpen(true)} />
      </View>

      {query.isLoading ? (
        <View className="mt-4">
          <LoadingList rows={4} rowHeight={84} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : data ? (
        <ScrollView
          contentContainerStyle={{ paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => {
                query.refetch();
              }}
              tintColor="#1b4332"
            />
          }>
          <View className="mx-4 mt-3 rounded-2xl bg-forest-800 p-5">
            <Text className="text-[10px] font-bold uppercase tracking-wider text-white/70">
              {EXPENSE_CATEGORY_ICONS[data.category]} {EXPENSE_CATEGORY_LABELS[data.category]} · spent on{' '}
              {data.item}
            </Text>
            <Text className="mt-1 text-3xl font-extrabold text-white">{formatINR(data.amount)}</Text>
            <Text className="mt-0.5 text-xs font-semibold text-white/80">
              {data.previousAmount === 0
                ? `Not bought in ${before}`
                : `${formatChange(data.changePercent) || 'Same as'} vs ${formatINR(data.previousAmount)} in ${before}`}
            </Text>
          </View>

          <View className="mx-4 mt-3 rounded-2xl bg-white p-4">
            <View className="flex-row" style={{ gap: 8 }}>
              <Cell
                label="Share of expenses"
                value={formatPercent(data.sharePercent)}
                caption="of the expense book"
              />
              <Cell
                label="Bought"
                value={`${data.count}×`}
                caption={data.quantity !== null && data.unit ? `${data.quantity} ${data.unit} in all` : undefined}
              />
            </View>
            <View className="mt-2 flex-row" style={{ gap: 8 }}>
              <Cell
                label="Average rate"
                value={data.rate !== null && data.unit ? `₹${data.rate.toLocaleString('en-IN')}/${data.unit}` : '—'}
                caption={data.rate === null ? 'Add quantity to see it' : undefined}
              />
              <Cell
                label={`Rate in ${before}`}
                value={
                  data.previousRate !== null && data.unit
                    ? `₹${data.previousRate.toLocaleString('en-IN')}/${data.unit}`
                    : '—'
                }
                caption={formatChange(data.rateChangePercent) || undefined}
              />
            </View>
          </View>

          {data.purchases.length === 0 ? (
            <EmptyState
              title={`No ${data.item} bought on these dates`}
              message={range.to < today ? 'Try another period.' : 'It will show here once you add it as an expense.'}
            />
          ) : (
            <Purchases data={data} />
          )}
        </ScrollView>
      ) : null}

      <PeriodSheet
        visible={customOpen}
        title="Choose dates"
        confirmLabel="Show"
        onPick={(_label, f, t) => {
          if (f && t) {
            setCustomRange({ from: f, to: t });
            setRangeKey('custom');
          }
        }}
        onClose={() => setCustomOpen(false)}
      />
    </Screen>
  );
}
