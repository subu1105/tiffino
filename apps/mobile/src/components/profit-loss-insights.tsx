import {
  formatINR,
  formatPercent,
  profitLossBreakdown,
  type ProfitLossDTO,
} from '@tiffino/shared';
import React from 'react';
import { ScrollView, Text, View } from 'react-native';

const BAR_COLOR: Record<string, string> = {
  kharcha: '#f77f00',
  cook: '#ffab52',
  fixed: '#b35505',
};
const CHART_HEIGHT = 120;

/** Percentage split of revenue + a day-by-day revenue/expense bar graph. */
export function ProfitLossInsights({ pnl }: { pnl: ProfitLossDTO }) {
  const rows = profitLossBreakdown(pnl);
  const scale = Math.max(pnl.revenue, pnl.expense, 1);
  const dayMax = Math.max(1, ...pnl.byDate.map((p) => Math.max(p.revenue, p.expense)));

  return (
    <>
      <View className="mx-4 mt-4 rounded-2xl bg-white p-4">
        <Text className="text-[11px] font-extrabold uppercase tracking-wider text-charcoal/50">
          Where the money went — % of revenue
        </Text>
        {rows.map((r) => {
          const isProfitRow = r.key === 'profit';
          const loss = isProfitRow && r.amount < 0;
          const color = isProfitRow ? (loss ? '#E05B4C' : '#27654e') : BAR_COLOR[r.key];
          return (
            <View key={r.key} className="mt-3">
              <View className="flex-row items-baseline justify-between">
                <Text
                  className={`mr-2 flex-1 text-sm text-charcoal ${isProfitRow ? 'font-extrabold' : 'font-semibold'}`}
                  numberOfLines={1}>
                  {r.label}
                </Text>
                <Text className="text-xs text-charcoal/55">{formatINR(Math.abs(r.amount))}</Text>
                <Text
                  className={`w-16 text-right text-sm font-extrabold ${
                    isProfitRow ? (loss ? 'text-danger' : 'text-forest-700') : 'text-charcoal'
                  }`}>
                  {formatPercent(r.percent === null ? null : Math.abs(r.percent))}
                </Text>
              </View>
              <View className="mt-1.5 h-2 overflow-hidden rounded-full bg-cream">
                <View
                  style={{
                    width: `${Math.min(100, (Math.abs(r.amount) / scale) * 100)}%`,
                    backgroundColor: color,
                  }}
                  className="h-full rounded-full"
                />
              </View>
            </View>
          );
        })}
        {pnl.revenue === 0 ? (
          <Text className="mt-3 text-[11px] text-charcoal/50">
            No revenue in this range, so percentages cannot be worked out.
          </Text>
        ) : null}
        {pnl.fixedCosts.length > 0 ? (
          <Text className="mt-3 border-t border-cream pt-2.5 text-[11px] text-charcoal/55">
            Fixed costs for these days:{' '}
            {pnl.fixedCosts.map((c) => `${c.item} ${formatINR(c.amount)}`).join(' · ')}
          </Text>
        ) : null}
      </View>

      {pnl.byDate.length > 1 ? (
        <View className="mx-4 mt-4 rounded-2xl bg-white p-4">
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] font-extrabold uppercase tracking-wider text-charcoal/50">
              Day by day
            </Text>
            <View className="flex-row items-center" style={{ gap: 10 }}>
              <View className="flex-row items-center" style={{ gap: 4 }}>
                <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#27855c' }} />
                <Text className="text-[11px] text-charcoal/60">Revenue</Text>
              </View>
              <View className="flex-row items-center" style={{ gap: 4 }}>
                <View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: '#f77f00' }} />
                <Text className="text-[11px] text-charcoal/60">Expense</Text>
              </View>
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator className="mt-3">
            <View className="flex-row items-end" style={{ gap: 10, paddingBottom: 6 }}>
              {pnl.byDate.map((p) => (
                <View key={p.date} className="items-center" style={{ width: 30 }}>
                  <View className="flex-row items-end" style={{ height: CHART_HEIGHT, gap: 2 }}>
                    <View
                      style={{
                        width: 12,
                        height: Math.max(p.revenue > 0 ? 2 : 0, (p.revenue / dayMax) * CHART_HEIGHT),
                        backgroundColor: '#27855c',
                        borderTopLeftRadius: 3,
                        borderTopRightRadius: 3,
                      }}
                    />
                    <View
                      style={{
                        width: 12,
                        height: Math.max(p.expense > 0 ? 2 : 0, (p.expense / dayMax) * CHART_HEIGHT),
                        backgroundColor: '#f77f00',
                        borderTopLeftRadius: 3,
                        borderTopRightRadius: 3,
                      }}
                    />
                  </View>
                  <Text className="mt-1 text-[10px] text-charcoal/55">{Number(p.date.slice(8))}</Text>
                  <Text
                    className={`text-[9px] font-bold ${p.profit >= 0 ? 'text-forest-700' : 'text-danger'}`}
                    numberOfLines={1}>
                    {p.profit >= 0 ? '+' : '−'}
                    {Math.abs(p.profit) >= 1000
                      ? `${Math.round(Math.abs(p.profit) / 100) / 10}k`
                      : Math.abs(p.profit)}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
          <Text className="mt-1 text-[10px] text-charcoal/45">
            Number under each day = that day&apos;s profit (+) or loss (−).
          </Text>
        </View>
      ) : null}
    </>
  );
}
