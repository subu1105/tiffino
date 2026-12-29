import {
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_LABELS,
  formatBusinessMonth,
  formatINR,
  type ExpenseBudgetDTO,
  type ExpenseCategory,
} from '@tiffino/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { errorMessage } from '@/components/error-state';
import { PromptModal } from '@/components/prompt-modal';
import { fetchExpenseBudgets, setExpenseBudget } from '@/lib/queries';
import { useToast } from '@/providers/toast';

export const BUDGET_COLOR: Record<ExpenseBudgetDTO['status'], string> = {
  none: '#aed2bf',
  ok: '#27654e',
  warning: '#E8930C',
  over: '#E05B4C',
};

/** One line that says where a budget stands, e.g. "82% used · ₹1,800 left". */
export function budgetLine(b: ExpenseBudgetDTO): string {
  if (b.budget === null) return '';
  const left = b.budget - b.spent;
  return left >= 0
    ? `${Math.round(b.percent ?? 0)}% used · ${formatINR(left)} left`
    : `${formatINR(-left)} over budget`;
}

/** This month's budget per expense category: spend against the limit, the
 *  month-end pace, and (for those who may record expenses) set / change it. */
export function BudgetsCard({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['expenses', 'budgets'], queryFn: fetchExpenseBudgets });
  const [editing, setEditing] = useState<ExpenseBudgetDTO | null>(null);

  const saveMutation = useMutation({
    mutationFn: ({ category, amount }: { category: ExpenseCategory; amount: number }) =>
      setExpenseBudget(category, amount),
    onSuccess: (data, { category, amount }) => {
      queryClient.setQueryData(['expenses', 'budgets'], data);
      toast.show(
        amount === 0
          ? `${EXPENSE_CATEGORY_LABELS[category]} budget removed.`
          : `${EXPENSE_CATEGORY_LABELS[category]} budget: ${formatINR(amount)} a month.`,
        'success',
      );
    },
    onError: (err) => toast.show(errorMessage(err), 'error'),
  });

  const data = query.data;
  const withBudget = (data?.budgets ?? []).filter((b) => b.budget !== null);
  const withoutBudget = (data?.budgets ?? []).filter((b) => b.budget === null);

  return (
    <View className="mx-4 mt-4 rounded-2xl bg-white p-4">
      <Text className="text-[11px] font-extrabold uppercase tracking-wider text-charcoal/50">
        Monthly budgets{data ? ` — ${formatBusinessMonth(data.month)}` : ''}
      </Text>

      {query.isLoading ? (
        <ActivityIndicator className="my-4" color="#1b4332" />
      ) : query.isError ? (
        <Pressable onPress={() => query.refetch()} accessibilityRole="button" className="py-3">
          <Text className="text-sm text-danger">Could not load budgets. Tap to retry.</Text>
        </Pressable>
      ) : (
        <>
          {withBudget.length === 0 ? (
            <Text className="mt-2 text-sm text-charcoal/55">
              {canEdit
                ? 'Set a monthly limit for a category. You get a warning at 80% and an alert when it is crossed.'
                : 'No budgets are set yet.'}
            </Text>
          ) : null}

          {withBudget.map((b) => (
            <Pressable
              key={b.category}
              onPress={() => setEditing(b)}
              disabled={!canEdit}
              accessibilityRole="button"
              accessibilityLabel={`${EXPENSE_CATEGORY_LABELS[b.category]} budget, ${budgetLine(b)}`}
              className="mt-3 min-h-[48px]">
              <View className="flex-row items-baseline justify-between">
                <Text className="mr-2 flex-1 text-sm font-bold text-charcoal" numberOfLines={1}>
                  {EXPENSE_CATEGORY_ICONS[b.category]} {EXPENSE_CATEGORY_LABELS[b.category]}
                </Text>
                <Text className="text-xs text-charcoal/60">
                  <Text className="font-extrabold text-charcoal">{formatINR(b.spent)}</Text> of{' '}
                  {formatINR(b.budget ?? 0)}
                </Text>
              </View>
              <View className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-cream">
                <View
                  style={{
                    width: `${Math.min(100, b.percent ?? 0)}%`,
                    backgroundColor: BUDGET_COLOR[b.status],
                  }}
                  className="h-full rounded-full"
                />
              </View>
              <Text
                className={`mt-1 text-[11px] font-semibold ${
                  b.status === 'over'
                    ? 'text-danger'
                    : b.status === 'warning'
                      ? 'text-flame-700'
                      : 'text-charcoal/55'
                }`}>
                {b.status === 'over' ? '⚠ ' : b.status === 'warning' ? '● ' : ''}
                {budgetLine(b)}
                {b.projected !== null && b.status !== 'over' && b.projected > (b.budget ?? 0)
                  ? ` · at this pace ${formatINR(b.projected)} by month end`
                  : ''}
              </Text>
            </Pressable>
          ))}

          {canEdit && withoutBudget.length > 0 ? (
            <>
              <Text className="mt-4 border-t border-cream pt-3 text-[11px] font-bold text-charcoal/50">
                {withBudget.length > 0 ? 'Add a budget for' : 'Set a budget for'}
              </Text>
              <View className="mt-2 flex-row flex-wrap" style={{ gap: 6 }}>
                {withoutBudget.map((b) => (
                  <Pressable
                    key={b.category}
                    onPress={() => setEditing(b)}
                    hitSlop={4}
                    accessibilityRole="button"
                    className="min-h-[36px] justify-center rounded-full bg-forest-50 px-3 active:bg-forest-100">
                    <Text className="text-xs font-bold text-forest-800">
                      + {EXPENSE_CATEGORY_LABELS[b.category]}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
        </>
      )}

      <PromptModal
        visible={editing !== null}
        title={editing ? `${EXPENSE_CATEGORY_LABELS[editing.category]} — monthly budget` : ''}
        message={
          editing
            ? `Spent so far this month: ${formatINR(editing.spent)}. Enter 0 to remove the budget.`
            : undefined
        }
        placeholder="Budget for the month (₹)"
        confirmLabel="Save"
        numeric
        initialValue={editing?.budget ? String(editing.budget) : ''}
        onDismiss={() => setEditing(null)}
        onConfirm={(text) => {
          const amount = text === '' ? 0 : Number(text);
          if (!editing) return;
          if (!Number.isInteger(amount) || amount < 0) {
            toast.show('Enter a whole-rupee amount.', 'error');
            return;
          }
          saveMutation.mutate({ category: editing.category, amount });
          setEditing(null);
        }}
      />
    </View>
  );
}
