import {
  formatBusinessDate,
  formatINR,
  formatPercent,
  profitLossBreakdown,
  type ProfitLossDTO,
} from '@tiffino/shared';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cls } from '../../lib/cls';

// Same series colours as the dashboard charts.
const REVENUE_COLOR = '#27855c';
const EXPENSE_COLOR = '#f77f00';
const PROFIT_COLOR = '#2B2D2F';

const BAR_TONE: Record<string, string> = {
  kharcha: 'bg-flame-500',
  cook: 'bg-flame-300',
  fixed: 'bg-flame-700',
};

/** Percentage split of revenue + the day-by-day revenue/expense/profit graph. */
export function ProfitLossInsights({ pnl }: { pnl: ProfitLossDTO }) {
  const rows = profitLossBreakdown(pnl);
  const scale = Math.max(pnl.revenue, pnl.expense, 1);
  const chartData = pnl.byDate.map((p) => ({
    label: `${Number(p.date.slice(8))}/${Number(p.date.slice(5, 7))}`,
    date: p.date,
    Revenue: p.revenue,
    Expense: p.expense,
    Profit: p.profit,
  }));

  return (
    <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Percentage split */}
      <div className="card p-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-charcoal/55">
          Where the money went — % of revenue
        </h2>
        <div className="mt-4 space-y-3.5">
          {rows.map((r) => {
            const isProfitRow = r.key === 'profit';
            const loss = isProfitRow && r.amount < 0;
            return (
              <div key={r.key}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className={cls('font-medium', isProfitRow && 'font-bold')}>{r.label}</span>
                  <span className="tnum whitespace-nowrap">
                    <span className="text-charcoal/60">{formatINR(Math.abs(r.amount))}</span>
                    <span
                      className={cls(
                        'ml-2 inline-block min-w-[3.5rem] text-right font-bold',
                        isProfitRow ? (loss ? 'text-danger' : 'text-forest-700') : 'text-charcoal',
                      )}
                    >
                      {formatPercent(r.percent === null ? null : Math.abs(r.percent))}
                    </span>
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#f1e9dc]">
                  <div
                    className={cls(
                      'h-full rounded-full',
                      isProfitRow ? (loss ? 'bg-danger' : 'bg-forest-600') : BAR_TONE[r.key],
                    )}
                    style={{ width: `${Math.min(100, (Math.abs(r.amount) / scale) * 100)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        {pnl.revenue === 0 && (
          <p className="mt-4 text-xs text-charcoal/50">
            No revenue in this range, so percentages cannot be worked out.
          </p>
        )}
        {pnl.fixedCosts.length > 0 && (
          <p className="mt-4 border-t border-[#f1e9dc] pt-3 text-xs text-charcoal/55">
            Fixed costs for these days:{' '}
            {pnl.fixedCosts.map((c) => `${c.item} ${formatINR(c.amount)}`).join(' · ')}
          </p>
        )}
      </div>

      {/* Graph */}
      <div className="card p-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-charcoal/55">
          Revenue vs expense — day by day
        </h2>
        {chartData.length < 2 ? (
          <p className="py-16 text-center text-sm text-charcoal/50">
            Pick Week, Month or a custom range to see the graph.
          </p>
        ) : (
          <div className="mt-3 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} barCategoryGap="24%" barGap={2}>
                <CartesianGrid vertical={false} stroke="#f1e9dc" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: '#e7decf' }}
                  tick={{ fontSize: 11, fill: '#6e6a63' }}
                />
                <YAxis
                  width={44}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: '#6e6a63' }}
                  tickFormatter={(v: number) =>
                    Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v)
                  }
                />
                <ReferenceLine y={0} stroke="#cfc5b4" />
                <Tooltip
                  cursor={{ fill: 'rgba(27,67,50,0.05)' }}
                  formatter={(value: number, name: string) => [
                    `${value < 0 ? '−' : ''}${formatINR(Math.abs(value))}`,
                    name,
                  ]}
                  labelFormatter={(_label, payload) => {
                    const date = payload?.[0]?.payload?.date as string | undefined;
                    return date ? formatBusinessDate(date) : '';
                  }}
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid #efe7db',
                    boxShadow: '0 6px 20px rgba(27,67,50,0.1)',
                    fontSize: 12,
                  }}
                />
                <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Revenue" fill={REVENUE_COLOR} radius={[4, 4, 0, 0]} />
                <Bar dataKey="Expense" fill={EXPENSE_COLOR} radius={[4, 4, 0, 0]} />
                <Line
                  dataKey="Profit"
                  type="monotone"
                  stroke={PROFIT_COLOR}
                  strokeWidth={2}
                  dot={{ r: 2.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
