import {
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_LABELS,
  addMonths,
  daysInMonth,
  formatBusinessDate,
  formatChange,
  formatINR,
  formatPercent,
  rangeForFilter,
  todayBusinessDate,
  type DateRange,
  type ExpenseCategory,
  type ExpenseInsightsDTO,
  type SpendBucketDTO,
} from '@tiffino/shared';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { BudgetsCard } from '@/components/budgets-card';
import { Chip } from '@/components/chip';
import { EmptyState } from '@/components/empty-state';
import { ErrorState } from '@/components/error-state';
import { LoadingList } from '@/components/loading-list';
import { PeriodSheet } from '@/components/period-sheet';
import { Screen } from '@/components/screen';
import { fetchExpenseInsights } from '@/lib/queries';
import { useRefreshOnFocus } from '@/lib/use-refresh-on-focus';
import { useCan } from '@/providers/auth';

type RangeKey = 'this-week' | 'this-month' | 'last-month' | 'custom';

function lastMonthRange(): DateRange {
  const month = addMonths(todayBusinessDate().slice(0, 7), -1);
  return { from: `${month}-01`, to: `${month}-${String(daysInMonth(month)).padStart(2, '0')}` };
}

/** "1 Nov – 29 Nov" without the weekday and year, for the "vs" captions. */
function shortRange(from: string, to: string): string {
  const short = (d: string) => formatBusinessDate(d).split(', ')[1]?.replace(/ \d{4}$/, '') ?? d;
  return from === to ? short(from) : `${short(from)} – ${short(to)}`;
}

function bucketIcon(key: SpendBucketDTO['key']): string {
  if (key === 'cook') return '👨‍🍳';
  if (key === 'fixed') return '🏠';
  return EXPENSE_CATEGORY_ICONS[key as ExpenseCategory];
}

/** Change against the period before: more spend is the bad direction. */
function ChangeTag({ percent }: { percent: number | null }) {
  const label = formatChange(percent);
  if (!label) return null;
  return (
    <Text
      className={`text-[11px] font-extrabold ${(percent ?? 0) > 0 ? 'text-danger' : 'text-forest-700'}`}>
      {label}
    </Text>
  );
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text className="text-[11px] font-extrabold uppercase tracking-wider text-charcoal/50">
      {children}
    </Text>
  );
}

function PerPlateCard({ data }: { data: ExpenseInsightsDTO }) {
  const left =
    data.costPerPlate !== null && data.revenuePerPlate !== null
      ? Math.round((data.revenuePerPlate - data.costPerPlate) * 10) / 10
      : null;
  const cells: { label: string; value: string; tone?: string }[] = [
    { label: 'Earned / thali', value: data.revenuePerPlate === null ? '—' : formatINR(data.revenuePerPlate) },
    { label: 'Cost / thali', value: data.costPerPlate === null ? '—' : formatINR(data.costPerPlate) },
    {
      label: left !== null && left < 0 ? 'Loss / thali' : 'Left / thali',
      value: left === null ? '—' : formatINR(Math.abs(left)),
      tone: left === null ? undefined : left < 0 ? 'text-danger' : 'text-forest-700',
    },
  ];
  return (
    <View className="mx-4 mt-4 rounded-2xl bg-white p-4">
      <SectionTitle>{`Per thali — ${data.plates} sold`}</SectionTitle>
      <View className="mt-3 flex-row" style={{ gap: 8 }}>
        {cells.map((c) => (
          <View key={c.label} className="flex-1 rounded-xl bg-cream p-3">
            <Text className="text-[10px] font-bold uppercase tracking-wider text-charcoal/50">
              {c.label}
            </Text>
            <Text className={`mt-1 text-lg font-extrabold ${c.tone ?? 'text-charcoal'}`}>{c.value}</Text>
          </View>
        ))}
      </View>
      {data.plates === 0 ? (
        <Text className="mt-3 text-xs text-charcoal/55">
          No thalis were booked on these dates, so the per-thali cost cannot be worked out.
        </Text>
      ) : (
        <>
          {data.previousCostPerPlate !== null && data.costPerPlate !== null ? (
            <Text className="mt-3 text-xs text-charcoal/60">
              Cost per thali was {formatINR(data.previousCostPerPlate)} in{' '}
              {shortRange(data.previousFrom, data.previousTo)}
              {data.costPerPlate > data.previousCostPerPlate
                ? ` — up ${formatINR(Math.round((data.costPerPlate - data.previousCostPerPlate) * 10) / 10)}.`
                : data.costPerPlate < data.previousCostPerPlate
                  ? ` — down ${formatINR(Math.round((data.previousCostPerPlate - data.costPerPlate) * 10) / 10)}.`
                  : ' — no change.'}
            </Text>
          ) : null}
          <View className="mt-3 border-t border-cream pt-3">
            <View className="flex-row items-baseline justify-between">
              <Text className="text-sm font-bold text-charcoal">Food cost</Text>
              <Text className="text-sm font-extrabold text-charcoal">
                {formatPercent(data.foodCostPercent)}
                <Text className="text-xs font-semibold text-charcoal/55"> of revenue</Text>
              </Text>
            </View>
            <Text className="mt-0.5 text-xs text-charcoal/55">
              Sabzi + kirana + dairy: {formatINR(data.foodCost)}
              {data.foodCostPerPlate !== null ? ` · ${formatINR(data.foodCostPerPlate)} per thali` : ''}
            </Text>
          </View>
        </>
      )}
    </View>
  );
}

function BucketsCard({ data }: { data: ExpenseInsightsDTO }) {
  const max = Math.max(1, ...data.buckets.map((b) => b.amount));
  return (
    <View className="mx-4 mt-4 rounded-2xl bg-white p-4">
      <SectionTitle>Where it went — biggest first</SectionTitle>
      {data.buckets.map((b, idx) => (
        <View key={b.key} className="mt-3">
          <View className="flex-row items-baseline">
            <Text
              className={`mr-2 flex-1 text-sm text-charcoal ${idx === 0 ? 'font-extrabold' : 'font-semibold'}`}
              numberOfLines={1}>
              {bucketIcon(b.key)} {b.label}
            </Text>
            <Text className="text-sm font-extrabold text-charcoal">{formatINR(b.amount)}</Text>
            <Text className="w-14 text-right text-xs font-bold text-charcoal/60">
              {formatPercent(b.sharePercent)}
            </Text>
          </View>
          <View className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-cream">
            <View
              style={{
                width: `${(b.amount / max) * 100}%`,
                backgroundColor: idx === 0 ? '#f77f00' : '#52977a',
              }}
              className="h-full rounded-full"
            />
          </View>
          <View className="mt-1 flex-row items-center" style={{ gap: 6 }}>
            <Text className="text-[11px] text-charcoal/50">
              {b.count > 0 ? `${b.count} ${b.count === 1 ? 'entry' : 'entries'} · ` : ''}
              {b.revenuePercent !== null ? `${formatPercent(b.revenuePercent)} of revenue · ` : ''}
              before {formatINR(b.previousAmount)}
            </Text>
            <ChangeTag percent={b.changePercent} />
          </View>
        </View>
      ))}
      <Text className="mt-3 border-t border-cream pt-2.5 text-[11px] text-charcoal/50">
        % = share of total cost. “Before” = {shortRange(data.previousFrom, data.previousTo)}.
      </Text>
    </View>
  );
}

function TopItemsCard({ data }: { data: ExpenseInsightsDTO }) {
  const router = useRouter();
  if (data.topItems.length === 0) return null;
  const openItem = (item: string) =>
    router.push({
      pathname: '/expense-items/detail',
      params: { item, from: data.from, to: data.to },
    });
  return (
    <View className="mx-4 mt-4 rounded-2xl bg-white p-4">
      <SectionTitle>Top items in the expense book</SectionTitle>
      {data.topItems.map((t, idx) => (
        <Pressable
          key={`${t.item}-${idx}`}
          onPress={() => openItem(t.item)}
          accessibilityRole="button"
          accessibilityLabel={`${t.item}, ${formatINR(t.amount)}. Open account`}
          className={`flex-row items-center py-2.5 active:bg-cream ${idx > 0 ? 'border-t border-cream' : 'mt-1'}`}>
          <Text className="w-6 text-xs font-extrabold text-charcoal/40">{idx + 1}</Text>
          <View className="mr-2 flex-1">
            <Text className="text-sm font-bold text-charcoal" numberOfLines={1}>
              {t.item}
            </Text>
            <Text className="mt-0.5 text-[11px] text-charcoal/55" numberOfLines={1}>
              {EXPENSE_CATEGORY_ICONS[t.category]} {EXPENSE_CATEGORY_LABELS[t.category]} · {t.count}×
              {t.quantity !== null && t.unit && t.rate !== null
                ? ` · ${t.quantity} ${t.unit} @ ₹${t.rate.toLocaleString('en-IN')}/${t.unit}`
                : ''}
            </Text>
            {t.previousRate !== null && t.rateChangePercent !== null && t.rateChangePercent !== 0 ? (
              <View className="mt-0.5 flex-row items-center" style={{ gap: 6 }}>
                <Text className="text-[11px] text-charcoal/55">
                  Rate was ₹{t.previousRate.toLocaleString('en-IN')}/{t.unit}
                </Text>
                <ChangeTag percent={t.rateChangePercent} />
              </View>
            ) : null}
          </View>
          <Text className="text-sm font-extrabold text-charcoal">{formatINR(t.amount)}</Text>
          <Text className="ml-1.5 text-base text-charcoal/30">›</Text>
        </Pressable>
      ))}
      <Pressable
        onPress={() =>
          router.push({
            pathname: '/expense-items',
            params: { range: 'custom', from: data.from, to: data.to },
          })
        }
        accessibilityRole="button"
        className="mt-1 min-h-[44px] items-center justify-center rounded-xl bg-forest-50 active:bg-forest-100">
        <Text className="text-sm font-bold text-forest-800">See all items ›</Text>
      </Pressable>
      <Text className="mt-2.5 border-t border-cream pt-2.5 text-[11px] text-charcoal/50">
        Add the quantity when you enter an expense to see its rate and how it changes.
      </Text>
    </View>
  );
}

/** Where the money went: category split, per-thali cost, budgets and top items. */
export default function ExpenseInsightsScreen() {
  const can = useCan();
  const [rangeKey, setRangeKey] = useState<RangeKey>('this-month');
  const [customRange, setCustomRange] = useState<DateRange | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  useRefreshOnFocus(['expenses']);

  const range: DateRange =
    rangeKey === 'custom' && customRange
      ? customRange
      : rangeKey === 'last-month'
        ? lastMonthRange()
        : rangeForFilter(rangeKey === 'this-week' ? 'this-week' : 'this-month');

  const query = useQuery({
    queryKey: ['expenses', 'insights', range.from, range.to],
    queryFn: () => fetchExpenseInsights(range.from, range.to),
    enabled: can('expenses.view'),
  });

  if (!can('expenses.view')) {
    return (
      <Screen title="Where the money went">
        <EmptyState title="No expense access" message="Ask the owner for expense permission." />
      </Screen>
    );
  }

  const data = query.data;

  return (
    <Screen
      title="Where the money went"
      subtitle={`${formatBusinessDate(range.from)} – ${formatBusinessDate(range.to)}`}>
      <View className="mt-2 flex-row flex-wrap px-4" style={{ gap: 8 }}>
        <Chip label="Week" selected={rangeKey === 'this-week'} onPress={() => setRangeKey('this-week')} />
        <Chip label="Month" selected={rangeKey === 'this-month'} onPress={() => setRangeKey('this-month')} />
        <Chip label="Last month" selected={rangeKey === 'last-month'} onPress={() => setRangeKey('last-month')} />
        <Chip label="Custom" selected={rangeKey === 'custom'} onPress={() => setCustomOpen(true)} />
      </View>

      {query.isLoading ? (
        <View className="mt-4">
          <LoadingList rows={4} rowHeight={96} />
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
          {/* Total cost and how it moved */}
          <View className="mx-4 mt-3 rounded-2xl bg-forest-800 p-5">
            <Text className="text-[10px] font-bold uppercase tracking-wider text-white/70">
              Total cost
            </Text>
            <Text className="mt-1 text-3xl font-extrabold text-white">{formatINR(data.totalCost)}</Text>
            <Text className="mt-0.5 text-xs font-semibold text-white/80">
              {data.changePercent === null
                ? `Nothing was spent in ${shortRange(data.previousFrom, data.previousTo)} to compare with`
                : `${formatChange(data.changePercent) || 'Same as'} vs ${formatINR(data.previousTotalCost)} in ${shortRange(data.previousFrom, data.previousTo)}`}
            </Text>
            <View className="mt-4 flex-row" style={{ gap: 12 }}>
              <View className="flex-1 rounded-xl bg-white/10 p-3">
                <Text className="text-[10px] font-bold uppercase tracking-wider text-white/70">
                  Tiffin revenue
                </Text>
                <Text className="mt-0.5 text-base font-extrabold text-white">
                  {formatINR(data.revenue)}
                </Text>
              </View>
              <View className="flex-1 rounded-xl bg-white/10 p-3">
                <Text className="text-[10px] font-bold uppercase tracking-wider text-white/70">
                  Biggest cost
                </Text>
                <Text className="mt-0.5 text-base font-extrabold text-white" numberOfLines={1}>
                  {data.buckets[0] && data.buckets[0].amount > 0 ? data.buckets[0].label : '—'}
                </Text>
                {data.buckets[0] && data.buckets[0].amount > 0 ? (
                  <Text className="mt-0.5 text-[10px] text-white/70">
                    {formatINR(data.buckets[0].amount)} · {formatPercent(data.buckets[0].sharePercent)}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>

          {data.buckets.length === 0 ? (
            <EmptyState
              title="Nothing spent on these dates"
              message="Add expenses in the Expenses tab and they are split by category here."
            />
          ) : (
            <BucketsCard data={data} />
          )}
          <PerPlateCard data={data} />
          <BudgetsCard canEdit={can('expenses.record')} />
          <TopItemsCard data={data} />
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
