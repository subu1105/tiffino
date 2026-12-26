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
import { Plus, Square, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { fieldErrorsFromDetails, isApiError } from '../../api/client';
import { addFixedCost, deleteFixedCost, getFixedCosts, stopFixedCost } from '../../api/endpoints';
import { useConfirm } from '../../components/ConfirmDialog';
import { ErrorState } from '../../components/EmptyState';
import { FormField } from '../../components/FormField';
import { Modal } from '../../components/Modal';
import { ListSkeleton, Spinner } from '../../components/Spinner';
import { useToast } from '../../components/Toast';

const SUGGESTIONS = ['Room rent', 'Gas cylinder', 'Electricity bill', 'Wifi'];

/** Monthly fixed costs (room rent, cylinder…). Profit & loss spreads each one
 *  over the days of its month. */
export function FixedCostsCard({ canRecord }: { canRecord: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const thisMonth = todayBusinessDate().slice(0, 7);

  const query = useQuery({ queryKey: ['expenses', 'fixed-costs'], queryFn: getFixedCosts });
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['expenses'] });
    void queryClient.invalidateQueries({ queryKey: ['profit-loss'] });
  };

  const [adding, setAdding] = useState(false);
  const [item, setItem] = useState('');
  const [amount, setAmount] = useState('');
  const [month, setMonth] = useState(thisMonth);
  const [recurring, setRecurring] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsed = createFixedCostSchema.safeParse({
        item: item.trim(),
        amount: amount.trim() === '' ? undefined : Number(amount),
        month,
        recurring,
      });
      if (!parsed.success) {
        const next: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? '');
          if (key && !(key in next)) next[key] = issue.message;
        }
        setErrors(next);
        throw new Error('validation');
      }
      return addFixedCost(parsed.data);
    },
    onSuccess: (c) => {
      invalidate();
      toast.success(
        `${c.item} — ${formatINR(c.amount)} · about ${formatINR(perDayShare(c.amount, c.month))} per day`,
        'Fixed cost added',
      );
      setItem('');
      setAmount('');
      setRecurring(false);
      setErrors({});
      setAdding(false);
    },
    onError: (err) => {
      if (err instanceof Error && err.message === 'validation') return;
      if (isApiError(err, 'VALIDATION_ERROR')) setErrors(fieldErrorsFromDetails(err.details));
      else toast.apiError(err, 'Could not add the fixed cost');
    },
  });

  const remove = async (c: FixedCostDTO) => {
    const { ok } = await confirm({
      title: 'Delete this fixed cost?',
      body: `${c.item} · ${formatINR(c.amount)} · ${fixedCostPeriodLabel(c)}. It is removed from profit & loss for every month.`,
      tone: 'danger',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    try {
      await deleteFixedCost(c.id);
      invalidate();
      toast.success('Fixed cost deleted');
    } catch (err) {
      toast.apiError(err, 'Delete failed');
    }
  };

  const stop = async (c: FixedCostDTO) => {
    // Stop after this month — or after its first month when it has not started yet.
    const endMonth = c.month > thisMonth ? c.month : thisMonth;
    const { ok } = await confirm({
      title: `Stop ${c.item}?`,
      body: `${formatBusinessMonth(endMonth)} is the last month it is charged. Earlier months stay as they are.`,
      confirmLabel: 'Stop',
    });
    if (!ok) return;
    try {
      await stopFixedCost(c.id, endMonth);
      invalidate();
      toast.success(`${c.item} stops after ${formatBusinessMonth(endMonth)}`);
    } catch (err) {
      toast.apiError(err, 'Could not stop it');
    }
  };

  const costs = query.data ?? [];
  const thisMonthTotal = costs
    .filter((c) => fixedCostChargedIn(c, thisMonth))
    .reduce((s, c) => s + c.amount, 0);

  return (
    <div className="mb-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-charcoal/55">
          Monthly fixed costs — {formatBusinessMonth(thisMonth)}: {formatINR(thisMonthTotal)}
          {thisMonthTotal > 0 && ` (about ${formatINR(perDayShare(thisMonthTotal, thisMonth))} per day)`}
        </h2>
        {canRecord && (
          <button type="button" className="btn btn-ghost py-1.5 text-sm" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add fixed cost
          </button>
        )}
      </div>
      <div className="card overflow-hidden">
        {query.isPending ? (
          <ListSkeleton />
        ) : query.isError ? (
          <ErrorState onRetry={() => query.refetch()} />
        ) : costs.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-charcoal/50">
            No fixed costs yet. Add room rent or the month's gas cylinder — profit & loss counts
            them day by day.
          </p>
        ) : (
          costs.map((c) => (
            <div
              key={c.id}
              className="flex items-center border-t border-[#f6f0e6] px-4 py-2.5 first:border-t-0"
            >
              <div className="mr-2 min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-charcoal">{c.item}</p>
                <p className="truncate text-xs text-charcoal/50">
                  {fixedCostPeriodLabel(c)} · about{' '}
                  {formatINR(perDayShare(c.amount, fixedCostChargedIn(c, thisMonth) ? thisMonth : c.month))}{' '}
                  per day
                </p>
              </div>
              <span className="tnum mr-2 whitespace-nowrap text-sm font-semibold">
                {formatINR(c.amount)}
                <span className="font-normal text-charcoal/45"> /month</span>
              </span>
              {canRecord && c.recurring && !c.endMonth && (
                <button
                  type="button"
                  className="rounded-lg p-1.5 text-charcoal/30 transition-all hover:bg-forest-50 hover:text-forest-800"
                  aria-label={`Stop ${c.item}`}
                  title="Stop repeating"
                  onClick={() => void stop(c)}
                >
                  <Square className="h-4 w-4" />
                </button>
              )}
              {canRecord && (
                <button
                  type="button"
                  className="rounded-lg p-1.5 text-charcoal/30 transition-all hover:bg-[#FDECEC] hover:text-danger"
                  aria-label={`Delete ${c.item}`}
                  onClick={() => void remove(c)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {adding && (
        <Modal
          title="Add monthly fixed cost"
          onClose={() => setAdding(false)}
          width="max-w-md"
          footer={
            <button
              type="submit"
              form="add-fixed-cost-form"
              className="btn btn-primary"
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending && (
                <Spinner className="h-4 w-4 border-white/40 border-t-white" />
              )}
              Save
            </button>
          }
        >
          <form
            id="add-fixed-cost-form"
            className="space-y-4"
            noValidate
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
          >
            <FormField label="What is it for? *" error={errors.item}>
              <input
                className="input"
                value={item}
                onChange={(e) => setItem(e.target.value)}
                placeholder="e.g. Room rent, Gas cylinder"
                maxLength={80}
                autoFocus
              />
            </FormField>
            <div className="-mt-2 flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="chip bg-forest-50 px-2.5 py-1 text-xs text-forest-800 hover:bg-forest-100"
                  onClick={() => setItem(s)}
                >
                  {s}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Amount for the month (₹) *" error={errors.amount}>
                <input
                  type="number"
                  min={1}
                  className="input tnum"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="15000"
                />
              </FormField>
              <FormField label="Month *" error={errors.month}>
                <input
                  type="month"
                  className="input"
                  value={month}
                  max={addMonths(thisMonth, 24)}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </FormField>
            </div>
            <label className="flex items-start gap-2.5 text-sm text-charcoal">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-forest-700"
                checked={recurring}
                onChange={(e) => setRecurring(e.target.checked)}
              />
              <span>
                Repeat every month
                <span className="block text-xs text-charcoal/50">
                  Tick for rent. Leave unticked for a cylinder — add one each time you use one.
                </span>
              </span>
            </label>
            {amount.trim() !== '' && Number(amount) > 0 && /^\d{4}-\d{2}$/.test(month) && (
              <p className="rounded-xl bg-forest-50 px-3 py-2 text-xs text-forest-800">
                About {formatINR(perDayShare(Number(amount), month))} per day is added to the
                expenses of {formatBusinessMonth(month)}.
              </p>
            )}
          </form>
        </Modal>
      )}
    </div>
  );
}
