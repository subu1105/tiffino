import {
  formatINR,
  orderBreakdown,
  orderLineTotal,
  orderOtherRateThalis,
  type OrderDTO,
} from '@tiffino/shared';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, Text, TextInput, View } from 'react-native';

/** "Of these N tiffins, how many are a special thali, and at what price?" —
 *  the rest of the order stays at the usual rate. */
export function SpecialThaliModal({
  order,
  onSave,
  onDismiss,
}: {
  order: OrderDTO | null;
  onSave: (specialQuantity: number, specialUnitPrice: number) => void;
  onDismiss: () => void;
}) {
  const [count, setCount] = useState('1');
  const [price, setPrice] = useState('');

  useEffect(() => {
    if (!order) return;
    setCount(String(order.specialQuantity > 0 ? order.specialQuantity : 1));
    setPrice(order.specialQuantity > 0 ? String(order.specialUnitPrice) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);

  // Thalis already given another rate as custom lines leave less room.
  const total =
    (order?.quantity ?? 1) -
    (order ? orderOtherRateThalis({ ...order, specialQuantity: 0 }) : 0);
  const c = Number(count);
  const p = Number(price);
  const valid =
    order !== null &&
    count !== '' && Number.isInteger(c) && c >= 1 && c <= total &&
    price !== '' && Number.isInteger(p) && p >= 0 && p <= 10000;
  const newTotal =
    valid && order ? orderLineTotal({ ...order, specialQuantity: c, specialUnitPrice: p }) : null;

  return (
    <Modal visible={order !== null} transparent animationType="fade" onRequestClose={onDismiss}>
      <KeyboardAvoidingView
        behavior="padding"
        className="flex-1 items-center justify-center bg-charcoal/50 px-6">
        <View className="w-full rounded-2xl bg-white p-5">
          <Text className="text-base font-bold text-charcoal">
            Special thali — {order?.customerName ?? ''}
          </Text>
          <Text className="mt-1 text-sm text-charcoal/60">
            {total} tiffin{total > 1 ? 's' : ''} at {formatINR(order?.unitPrice ?? 0)}. How many are a
            special thali, and its price? The rest stay at the usual rate.
          </Text>
          <View className="mt-4 flex-row" style={{ gap: 10 }}>
            <View className="flex-1">
              <Text className="mb-1 text-xs font-bold text-charcoal/60">Special thalis</Text>
              <TextInput
                value={count}
                onChangeText={setCount}
                keyboardType="number-pad"
                selectTextOnFocus
                className="min-h-[48px] rounded-xl bg-cream px-4 py-2.5 text-base text-charcoal"
              />
            </View>
            <View className="flex-1">
              <Text className="mb-1 text-xs font-bold text-charcoal/60">Price each (₹)</Text>
              <TextInput
                value={price}
                onChangeText={setPrice}
                keyboardType="number-pad"
                placeholder="120"
                placeholderTextColor="#2B2D2F55"
                className="min-h-[48px] rounded-xl bg-cream px-4 py-2.5 text-base text-charcoal"
              />
            </View>
          </View>
          <View className="mt-3 min-h-[40px] justify-center rounded-xl bg-forest-50 px-3 py-2">
            <Text className="text-sm font-bold text-forest-800">
              {valid && order && newTotal !== null
                ? `${orderBreakdown({ ...order, specialQuantity: c, specialUnitPrice: p })} = ${formatINR(newTotal)}`
                : `Special thalis: 1 to ${total}, and a price.`}
            </Text>
          </View>
          <View className="mt-5 flex-row items-center justify-end" style={{ gap: 8 }}>
            {order && order.specialQuantity > 0 ? (
              <Pressable
                onPress={() => onSave(0, 0)}
                accessibilityRole="button"
                className="mr-auto min-h-[44px] items-center justify-center rounded-xl px-2">
                <Text className="font-bold text-danger">Remove</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={onDismiss}
              accessibilityRole="button"
              className="min-h-[44px] items-center justify-center rounded-xl px-4">
              <Text className="font-bold text-charcoal/60">Back</Text>
            </Pressable>
            <Pressable
              onPress={() => valid && onSave(c, p)}
              disabled={!valid}
              accessibilityRole="button"
              className={`min-h-[44px] items-center justify-center rounded-xl px-5 ${valid ? 'bg-forest-800' : 'bg-charcoal/20'}`}>
              <Text className="font-bold text-white">Save</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
