import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_ICONS,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_UNITS,
  guessExpenseCategory,
  type ExpenseCatalogItemDTO,
  type ExpenseCategory,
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

import { useConfirmSheet } from '@/components/confirm-sheet';
import { EmptyState } from '@/components/empty-state';
import { ErrorState, errorMessage } from '@/components/error-state';
import { LoadingList } from '@/components/loading-list';
import { PrimaryButton } from '@/components/primary-button';
import { Screen } from '@/components/screen';
import { deleteExpenseItem, fetchExpenseCatalog, saveExpenseItem } from '@/lib/queries';
import { useCan } from '@/providers/auth';
import { useToast } from '@/providers/toast';

/** The item list: add the things you buy again and again (name, category,
 *  unit) so adding an expense is one tap. Items from past expenses show too. */
export default function ItemListScreen() {
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const sheet = useConfirmSheet();
  const queryClient = useQueryClient();
  const canEdit = can('expenses.record');

  const query = useQuery({
    queryKey: ['expenses', 'catalog'],
    queryFn: fetchExpenseCatalog,
    enabled: can('expenses.view'),
  });

  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [pickedCategory, setPickedCategory] = useState<ExpenseCategory | null>(null);
  const category = pickedCategory ?? guessExpenseCategory(name);
  const [unit, setUnit] = useState<ExpenseUnit | null>(null);
  const [formError, setFormError] = useState('');

  const openForm = (from?: ExpenseCatalogItemDTO) => {
    setName(from?.name ?? '');
    setPickedCategory(from?.category ?? null);
    setUnit(from?.unit ?? null);
    setFormError('');
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!name.trim()) {
        setFormError('Give the item a name.');
        throw new Error('validation');
      }
      setFormError('');
      return saveExpenseItem({ name: name.trim(), category, unit });
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['expenses', 'catalog'] });
      toast.show(`${saved.name} is in your item list.`, 'success');
      setFormOpen(false);
    },
    onError: (err) => {
      if (err instanceof Error && err.message === 'validation') return;
      toast.show(errorMessage(err), 'error');
    },
  });

  const onRowPress = (row: ExpenseCatalogItemDTO) => {
    void (async () => {
      const items = [
        { label: '📈  See what it costs' },
        ...(canEdit ? [{ label: row.saved ? '✏️  Change category / unit' : '★  Save to my item list' }] : []),
        ...(canEdit && row.saved && row.id ? [{ label: '🗑  Remove from the list' }] : []),
      ];
      const choice = await sheet.actions(
        row.name,
        `${EXPENSE_CATEGORY_LABELS[row.category]}${row.unit ? ` · ${row.unit}` : ''}`,
        items,
      );
      if (choice === 0) {
        router.push({ pathname: '/expense-items/detail', params: { item: row.name } });
      } else if (choice === 1) {
        openForm(row);
      } else if (choice === 2 && row.id) {
        try {
          await deleteExpenseItem(row.id);
          queryClient.invalidateQueries({ queryKey: ['expenses', 'catalog'] });
          toast.show(`${row.name} removed from the list. Its past expenses stay.`, 'success');
        } catch (err) {
          toast.show(errorMessage(err), 'error');
        }
      }
    })();
  };

  if (!can('expenses.view')) {
    return (
      <Screen title="Item list">
        <EmptyState title="No expense access" message="Ask the owner for expense permission." />
      </Screen>
    );
  }

  const all = query.data ?? [];
  const needle = search.trim().toLowerCase();
  const rows = needle ? all.filter((r) => r.name.toLowerCase().includes(needle)) : all;

  return (
    <Screen title="Item list" subtitle="Items you buy — tap one while adding an expense">
      {canEdit ? (
        <View className="mx-4 mt-2">
          <PrimaryButton label="+ NEW ITEM" variant="flame" compact onPress={() => openForm()} />
        </View>
      ) : null}
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search an item"
        placeholderTextColor="#2B2D2F55"
        autoCorrect={false}
        className="mx-4 mt-2.5 min-h-[46px] rounded-2xl bg-white px-4 text-base text-charcoal"
      />

      {query.isLoading ? (
        <View className="mt-4">
          <LoadingList rows={7} rowHeight={52} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.name}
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
          ListEmptyComponent={
            <EmptyState
              title={needle ? 'No item matches' : 'No items yet'}
              message={
                needle
                  ? 'Add it with “+ New item”.'
                  : 'Add the things you buy often. Items from your expenses show here too.'
              }
            />
          }
          renderItem={({ item: row }) => (
            <Pressable
              onPress={() => onRowPress(row)}
              accessibilityRole="button"
              accessibilityLabel={`${row.name}. Options`}
              className="mx-4 mb-1.5 min-h-[52px] flex-row items-center rounded-xl bg-white px-3.5 py-2 active:bg-forest-50">
              <Text className="mr-2.5 text-lg">{EXPENSE_CATEGORY_ICONS[row.category]}</Text>
              <View className="mr-2 flex-1">
                <Text className="text-sm font-bold text-charcoal" numberOfLines={1}>
                  {row.name}
                  {row.saved ? <Text className="text-flame-500"> ★</Text> : null}
                </Text>
                <Text className="mt-0.5 text-[11px] text-charcoal/55" numberOfLines={1}>
                  {EXPENSE_CATEGORY_LABELS[row.category]}
                  {row.unit ? ` · ${row.unit}` : ''}
                  {row.timesBought > 0 ? ` · bought ${row.timesBought}×` : ' · not bought yet'}
                </Text>
              </View>
              <Text className="text-lg text-charcoal/30">›</Text>
            </Pressable>
          )}
        />
      )}

      <Modal visible={formOpen} transparent animationType="slide" onRequestClose={() => setFormOpen(false)}>
        <KeyboardAvoidingView behavior="padding" className="flex-1">
          <Pressable className="flex-1 bg-charcoal/50" accessibilityLabel="Close" onPress={() => setFormOpen(false)} />
          <ScrollView
            className="rounded-t-3xl bg-cream"
            style={{ flexGrow: 0, maxHeight: '88%' }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, paddingTop: 12 }}
            keyboardShouldPersistTaps="handled">
            <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-charcoal/15" />
            <Text className="text-lg font-extrabold text-forest-800">Item</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Name — e.g. Tamatar"
              placeholderTextColor="#2B2D2F55"
              className="mt-3 min-h-[52px] rounded-2xl bg-white px-4 text-base text-charcoal"
            />
            <Text className="mt-2.5 text-[10px] font-bold uppercase tracking-wider text-charcoal/45">
              Category
            </Text>
            <View className="mt-1.5 flex-row flex-wrap" style={{ gap: 6 }}>
              {EXPENSE_CATEGORIES.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setPickedCategory(c)}
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityState={{ selected: c === category }}
                  className={`min-h-[36px] justify-center rounded-full border px-3 ${
                    c === category ? 'border-forest-800 bg-forest-800' : 'border-forest-100 bg-white'
                  }`}>
                  <Text className={`text-xs font-bold ${c === category ? 'text-cream' : 'text-charcoal/75'}`}>
                    {EXPENSE_CATEGORY_ICONS[c]} {EXPENSE_CATEGORY_LABELS[c]}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text className="mt-2.5 text-[10px] font-bold uppercase tracking-wider text-charcoal/45">
              Bought in (optional)
            </Text>
            <View className="mt-1.5 flex-row flex-wrap" style={{ gap: 6 }}>
              {EXPENSE_UNITS.map((u) => (
                <Pressable
                  key={u}
                  onPress={() => setUnit(u === unit ? null : u)}
                  hitSlop={4}
                  accessibilityRole="button"
                  accessibilityState={{ selected: u === unit }}
                  className={`min-h-[36px] min-w-[44px] items-center justify-center rounded-full border px-3 ${
                    u === unit ? 'border-flame-500 bg-flame-500' : 'border-forest-100 bg-white'
                  }`}>
                  <Text className={`text-xs font-bold ${u === unit ? 'text-white' : 'text-charcoal/75'}`}>{u}</Text>
                </Pressable>
              ))}
            </View>
            {formError ? <Text className="mt-1.5 text-xs font-semibold text-danger">{formError}</Text> : null}
            <View className="mt-4">
              <PrimaryButton
                label={saveMutation.isPending ? 'SAVING…' : 'SAVE ITEM'}
                variant="flame"
                onPress={() => saveMutation.mutate()}
              />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </Screen>
  );
}
