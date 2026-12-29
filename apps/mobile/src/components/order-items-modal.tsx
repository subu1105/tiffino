import {
  MAX_ORDER_ITEMS,
  formatINR,
  orderBreakdown,
  orderLineTotal,
  orderOtherRateThalis,
  type OrderDTO,
  type OrderItemDTO,
} from '@tiffino/shared';
import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Chip } from '@/components/chip';

/** Custom lines of one booking, typed in by hand:
 *   - a thali at another rate ("of 10 thalis, one is ₹140") — inside the count;
 *   - an extra on top ("1 roti, ₹10").
 *  The total is worked out live; Save replaces the booking's lines. */
export function OrderItemsModal({
  order,
  saving = false,
  onSave,
  onDismiss,
}: {
  order: OrderDTO | null;
  saving?: boolean;
  onSave: (items: OrderItemDTO[]) => void;
  onDismiss: () => void;
}) {
  const [items, setItems] = useState<OrderItemDTO[]>([]);
  const [kind, setKind] = useState<OrderItemDTO['kind']>('extra');
  const [name, setName] = useState('');
  const [rate, setRate] = useState('');
  const [count, setCount] = useState('1');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!order) return;
    setItems(order.items ?? []);
    setKind('extra');
    setName('');
    setRate('');
    setCount('1');
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);

  if (!order) return null;

  const quantity = order.quantity ?? 1;
  const draft = { ...order, items };
  const usualLeft = quantity - orderOtherRateThalis(draft);
  const total = orderLineTotal(draft);

  const add = () => {
    const r = Number(rate);
    const c = Number(count);
    if (kind === 'extra' && !name.trim()) return setError('Write the item name — e.g. Roti.');
    if (rate === '' || !Number.isInteger(r) || r < 0 || r > 10000) {
      return setError('Rate: whole rupees for one piece.');
    }
    if (count === '' || !Number.isInteger(c) || c < 1 || c > 500) {
      return setError('How many: a whole number, 1 or more.');
    }
    if (kind === 'thali' && c > usualLeft) {
      return setError(
        usualLeft > 0
          ? `Only ${usualLeft} thali(s) are left at the usual rate — increase the order quantity first.`
          : 'Every thali already has its own rate — increase the order quantity first.',
      );
    }
    if (items.length >= MAX_ORDER_ITEMS) return setError(`At most ${MAX_ORDER_ITEMS} lines per order.`);
    setItems([...items, { kind, name: name.trim(), quantity: c, unitPrice: r }]);
    setName('');
    setRate('');
    setCount('1');
    setError('');
  };

  const changed = JSON.stringify(items) !== JSON.stringify(order.items ?? []);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onDismiss}>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <Pressable className="flex-1 bg-charcoal/50" accessibilityLabel="Close" onPress={onDismiss} />
        <ScrollView
          className="rounded-t-3xl bg-cream"
          style={{ flexGrow: 0, maxHeight: '90%' }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36, paddingTop: 12 }}
          keyboardShouldPersistTaps="handled">
          <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-charcoal/15" />
          <Text className="text-lg font-extrabold text-forest-800">Items — {order.customerName}</Text>
          <Text className="mt-0.5 text-xs text-charcoal/60">
            {quantity} thali{quantity > 1 ? 's' : ''} · usual rate {formatINR(order.unitPrice)}
          </Text>

          {/* The bill as it stands */}
          <View className="mt-3 rounded-2xl bg-white p-3.5">
            <View className="flex-row items-center py-1">
              <Text className="flex-1 text-sm text-charcoal">
                {usualLeft} thali{usualLeft === 1 ? '' : 's'} at the usual rate
              </Text>
              <Text className="text-sm font-bold text-charcoal">
                {formatINR(Math.max(0, usualLeft) * order.unitPrice)}
              </Text>
            </View>
            {order.specialQuantity > 0 ? (
              <View className="flex-row items-center border-t border-cream py-1">
                <Text className="flex-1 text-sm text-charcoal">
                  {order.specialQuantity} special thali × {formatINR(order.specialUnitPrice)}
                </Text>
                <Text className="text-sm font-bold text-charcoal">
                  {formatINR(order.specialQuantity * order.specialUnitPrice)}
                </Text>
              </View>
            ) : null}
            {items.map((i, idx) => (
              <View key={`${idx}-${i.name}`} className="flex-row items-center border-t border-cream py-1">
                <Text className="flex-1 text-sm text-charcoal" numberOfLines={1}>
                  {i.quantity} {i.name || 'thali'} × {formatINR(i.unitPrice)}
                  <Text className="text-[11px] text-charcoal/50">
                    {i.kind === 'thali' ? '  · thali' : '  · extra'}
                  </Text>
                </Text>
                <Text className="text-sm font-bold text-charcoal">
                  {formatINR(i.quantity * i.unitPrice)}
                </Text>
                <Pressable
                  onPress={() => setItems(items.filter((_, j) => j !== idx))}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${i.name || 'thali'}`}
                  className="ml-2 h-9 w-9 items-center justify-center rounded-lg active:bg-danger/10">
                  <Text className="text-sm font-bold text-danger">✕</Text>
                </Pressable>
              </View>
            ))}
            <View className="mt-1 flex-row items-center border-t-2 border-forest-800 pt-2">
              <Text className="flex-1 text-sm font-extrabold text-forest-800">Total</Text>
              <Text className="text-lg font-extrabold text-forest-800">{formatINR(total)}</Text>
            </View>
            <Text className="mt-1 text-[11px] text-charcoal/55">{orderBreakdown(draft)}</Text>
          </View>

          {/* Add a line */}
          <Text className="mt-4 text-[10px] font-bold uppercase tracking-wider text-charcoal/45">
            Add
          </Text>
          <View className="mt-1.5 flex-row flex-wrap" style={{ gap: 8 }}>
            <Chip label="Extra item (roti…)" selected={kind === 'extra'} onPress={() => setKind('extra')} />
            <Chip
              label="Thali at another rate"
              selected={kind === 'thali'}
              onPress={() => setKind('thali')}
            />
          </View>
          <Text className="mt-1.5 text-[11px] text-charcoal/55">
            {kind === 'extra'
              ? 'Added on top of the thalis — the thali count stays the same.'
              : `One of these ${quantity} thalis at its own rate — the count stays ${quantity}.`}
          </Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={kind === 'extra' ? 'Item name — e.g. Roti' : 'Name (optional) — e.g. Paneer thali'}
            placeholderTextColor="#2B2D2F55"
            maxLength={40}
            className="mt-2 min-h-[50px] rounded-2xl bg-white px-4 text-base text-charcoal"
          />
          <View className="mt-2 flex-row items-end" style={{ gap: 8 }}>
            <View className="flex-1">
              <Text className="mb-1 text-[10px] font-bold uppercase tracking-wider text-charcoal/45">
                Rate each (₹)
              </Text>
              <TextInput
                value={rate}
                onChangeText={(t) => setRate(t.replace(/\D/g, ''))}
                keyboardType="number-pad"
                placeholder={kind === 'extra' ? '10' : '140'}
                placeholderTextColor="#2B2D2F55"
                className="min-h-[50px] rounded-2xl bg-white px-4 text-base text-charcoal"
              />
            </View>
            <View className="w-[92px]">
              <Text className="mb-1 text-[10px] font-bold uppercase tracking-wider text-charcoal/45">
                How many
              </Text>
              <TextInput
                value={count}
                onChangeText={(t) => setCount(t.replace(/\D/g, ''))}
                keyboardType="number-pad"
                selectTextOnFocus
                className="min-h-[50px] rounded-2xl bg-white px-4 text-base text-charcoal"
              />
            </View>
            <Pressable
              onPress={add}
              accessibilityRole="button"
              className="min-h-[50px] items-center justify-center rounded-2xl bg-forest-800 px-5 active:opacity-90">
              <Text className="text-sm font-extrabold text-cream">+ ADD</Text>
            </Pressable>
          </View>
          {error ? <Text className="mt-1.5 text-xs font-semibold text-danger">{error}</Text> : null}

          <View className="mt-5 flex-row" style={{ gap: 10 }}>
            <Pressable
              onPress={onDismiss}
              accessibilityRole="button"
              className="min-h-[50px] flex-1 items-center justify-center rounded-2xl bg-white active:bg-forest-50">
              <Text className="text-sm font-bold text-forest-700">BACK</Text>
            </Pressable>
            <Pressable
              onPress={() => onSave(items)}
              disabled={!changed || saving}
              accessibilityRole="button"
              className={`min-h-[50px] flex-1 items-center justify-center rounded-2xl ${
                changed && !saving ? 'bg-flame-500 active:bg-flame-600' : 'bg-charcoal/20'
              }`}>
              <Text className="text-sm font-extrabold text-white">
                {saving ? 'SAVING…' : `SAVE · ${formatINR(total)}`}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
