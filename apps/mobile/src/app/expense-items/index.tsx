import {
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_LABELS,
  formatBusinessDate,
  formatChange,
  formatINR,
  formatPercent,
  type DateRange,
  type ExpenseItemSummaryDTO,
} from '@tiffino/shared';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, TextInput, View } from 'react-native';

import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { LoadingList } from '@/components/loading-list';
import { PeriodSheet } from '@/components/period-sheet';
import { Screen } from '@/components/screen';
import { resolveExpenseRange, shortRange, type ExpenseRangeKey } from '@/lib/expense-range';
import { fetchExpenseItems } from '@/lib/queries';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';
import { useCan } from '@/providers/auth';

function ItemRow({
  row,
  rank,
  max,
  onPress,
}: {
  row: ExpenseItemSummaryDTO;
  rank: number;
  max: number;
  onPress: () => void;
}) {
  const change = formatChange(row.changePercent);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${row.item}, ${formatINR(row.amount)}. Open account`}
      className="mx-4 mb-2 rounded-2xl bg-white px-4 py-3 active:bg-forest-50">
      <View className="flex-row items-baseline">
        <Text className="w-7 text-xs font-extrabold text-charcoal/40">{rank}</Text>
        <Text className="mr-2 flex-1 text-sm font-bold text-charcoal" numberOfLines={1}>
          {row.item}
        </Text>
        <Text className="text-sm font-extrabold text-charcoal">{formatINR(row.amount)}</Text>
        <Text className="w-12 text-right text-xs font-bold text-charcoal/60">
          {formatPercent(row.sharePercent)}
        </Text>
      </View>
      <View className="ml-7 mt-1.5 h-2 overflow-hidden rounded-full bg-cream">
        <View
          style={{ width: `${(row.amount / max) * 100}%`, backgroundColor: rank === 1 ? '#f77f00' : '#52977a' }}
          className="h-full rounded-full"
        />
      </View>
      <View className="ml-7 mt-1 flex-row items-center" style={{ gap: 6 }}>
        <Text className="flex-1 text-[11px] text-charcoal/55" numberOfLines={1}>
          {EXPENSE_CATEGORY_ICONS[row.category]} {EXPENSE_CATEGORY_LABELS[row.category]} · {row.count}×
          {row.quantity !== null && row.unit && row.rate !== null
            ? ` · ${row.quantity} ${row.unit} @ ₹${row.rate.toLocaleString('en-IN')}/${row.unit}`
            : ''}
        </Text>
        {change ? (
          <Text
            className={`text-[11px] font-extrabold ${(row.changePercent ?? 0) > 0 ? 'text-danger' : 'text-forest-700'}`}>
            {change}
          </Text>
        ) : null}
        <Text className="text-base text-charcoal/30">›</Text>
      </View>
    </Pressable>
  );
}

/** All items: everything bought in the range, costliest first, searchable.
 *  Tap an item for its full account. */
export default function ExpenseItemsScreen() {
  const can = useCan();
  const router = useRouter();
  const params = useLocalSearchParams<{ range?: string; from?: string; to?: string }>();
  const startKey: ExpenseRangeKey =
    params.range === 'this-week' || params.range === 'last-month' || params.range === 'custom'
      ? params.range
      : 'this-month';
  const [rangeKey, setRangeKey] = useState<ExpenseRangeKey>(
    startKey === 'custom' && !(params.from && params.to) ? 'this-month' : startKey,
  );
  const [customRange, setCustomRange] = useState<DateRange | null>(
    params.from && params.to ? { from: params.from, to: params.to } : null,
  );
  const [customOpen, setCustomOpen] = useState(false);
  const [search, setSearch] = useState('');
  useRefreshOnFocus(['expenses']);

  const range = resolveExpenseRange(rangeKey, customRange);
  const query = useQuery({
    queryKey: ['expenses', 'items', range.from, range.to],
    queryFn: () => fetchExpenseItems(range.from, range.to),
    enabled: can('expenses.view'),
  });

  if (!can('expenses.view')) {
    return (
      <Screen title="All items">
        <EmptyState title="No expense access" message="Ask the owner for expense permission." />
      </Screen>
    );
  }

  const data = query.data;
  const all = data?.items ?? [];
  const needle = search.trim().toLowerCase();
  const rows = needle ? all.filter((r) => r.item.toLowerCase().includes(needle)) : all;
  const max = Math.max(1, ...all.map((r) => r.amount));

  return (
    <Screen
      title="All items"
      subtitle={`${formatBusinessDate(range.from)} – ${formatBusinessDate(range.to)}`}>
      <View className="mt-2 flex-row flex-wrap px-4" style={{ gap: 8 }}>
        <Chip label="Week" selected={rangeKey === 'this-week'} onPress={() => setRangeKey('this-week')} />
        <Chip label="Month" selected={rangeKey === 'this-month'} onPress={() => setRangeKey('this-month')} />
        <Chip label="Last month" selected={rangeKey === 'last-month'} onPress={() => setRangeKey('last-month')} />
        <Chip label="Custom" selected={rangeKey === 'custom'} onPress={() => setCustomOpen(true)} />
      </View>

      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search an item — e.g. Tamatar"
        placeholderTextColor="#2B2D2F55"
        autoCorrect={false}
        className="mx-4 mt-2.5 min-h-[46px] rounded-2xl bg-white px-4 text-base text-charcoal"
      />

      {query.isLoading ? (
        <View className="mt-4">
          <LoadingList rows={6} rowHeight={72} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.item}
          contentContainerStyle={{ paddingTop: 10, paddingBottom: 32 }}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={query.isRefetching}
              onRefresh={() => {
                query.refetch();
              }}
              tintColor="#1b4332"
            />
          }
          ListHeaderComponent={
            data && all.length > 0 ? (
              <Text className="mx-4 mb-2 text-xs text-charcoal/60">
                {all.length} {all.length === 1 ? 'item' : 'items'} · {formatINR(data.total)} in the expense
                book. ▲▼ compares with {shortRange(data.previousFrom, data.previousTo)}.
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              title={needle ? 'No item matches' : 'Nothing bought on these dates'}
              message={needle ? 'Try a shorter name or another period.' : 'Add expenses in the Expenses tab.'}
            />
          }
          renderItem={({ item: row }) => (
            <ItemRow
              row={row}
              rank={all.indexOf(row) + 1}
              max={max}
              onPress={() =>
                router.push({
                  pathname: '/expense-items/detail',
                  params: { item: row.item, from: range.from, to: range.to },
                })
              }
            />
          )}
        />
      )}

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
