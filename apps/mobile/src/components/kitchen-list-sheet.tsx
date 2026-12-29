import {
  buildKitchenListText,
  formatBusinessDate,
  kitchenListToTableReport,
  MEAL_LABELS,
  NO_LOCATION_LABEL,
  type MealType,
} from '@tiffino/shared';
import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/primary-button';
import { errorMessage } from '@/components/error-state';
import { fetchKitchenList } from '@/lib/queries';
import { shareCachedFile } from '@/lib/share-file';
import { prepareTableReportFile } from '@/lib/statement-pdf';
import { useToast } from '@/providers/toast';

/** The cook's list for one meal: location-wise tiffin counts and, per
 *  customer, special thalis and add-ons. Send it as WhatsApp text or a PDF. */
export function KitchenListSheet({
  visible,
  date,
  meal,
  onClose,
}: {
  visible: boolean;
  date: string;
  meal: MealType;
  onClose: () => void;
}) {
  const toast = useToast();
  const [buildingPdf, setBuildingPdf] = useState(false);
  const query = useQuery({
    queryKey: ['kitchen-list', date, meal],
    queryFn: () => fetchKitchenList(date, meal),
    enabled: visible,
  });
  const list = query.data;

  const sendText = () => {
    if (!list) return;
    Share.share({ message: buildKitchenListText(list) }).catch(() => {
      toast.show('Could not open sharing on this device.', 'error');
    });
  };

  const sendPdf = () => {
    if (!list) return;
    void (async () => {
      setBuildingPdf(true);
      try {
        const { ready } = await prepareTableReportFile(kitchenListToTableReport(list));
        await shareCachedFile(ready.file, ready.mimeType, buildKitchenListText(list));
      } catch (err) {
        toast.show(`PDF failed — ${errorMessage(err)}`, 'error');
      } finally {
        setBuildingPdf(false);
      }
    })();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable className="flex-1 bg-charcoal/50" onPress={onClose} accessibilityLabel="Close" />
      <View className="max-h-[85%] rounded-t-3xl bg-cream px-5 pb-8 pt-3">
        <View className="mb-3 h-1.5 w-12 self-center rounded-full bg-charcoal/15" />
        <Text className="text-lg font-extrabold text-forest-800">
          Kitchen list — {MEAL_LABELS[meal]}
        </Text>
        <Text className="mt-0.5 text-xs text-charcoal/55">
          {formatBusinessDate(date)}
          {list ? ` · ${list.totalTiffins} tiffin · ${list.locations.length} location${list.locations.length === 1 ? '' : 's'}` : ''}
        </Text>

        {query.isLoading ? (
          <View className="py-10">
            <ActivityIndicator color="#1b4332" />
          </View>
        ) : query.isError || !list ? (
          <View className="py-6">
            <Text className="text-center text-sm text-charcoal/60">
              Could not load the list — {errorMessage(query.error)}
            </Text>
            <View className="mt-3">
              <PrimaryButton label="Try again" compact onPress={() => void query.refetch()} />
            </View>
          </View>
        ) : list.locations.length === 0 ? (
          <Text className="py-8 text-center text-sm text-charcoal/60">
            No {meal} orders booked for this date yet.
          </Text>
        ) : (
          <ScrollView className="mt-3" contentContainerStyle={{ paddingBottom: 8 }}>
            {list.locations.map((loc) => (
              <View key={loc.location || '-'} className="mb-3 overflow-hidden rounded-2xl bg-white">
                <View className="flex-row items-center justify-between bg-forest-100 px-4 py-2.5">
                  <Text className="flex-1 text-sm font-extrabold text-forest-800" numberOfLines={1}>
                    📍 {loc.location || NO_LOCATION_LABEL}
                  </Text>
                  <Text className="text-base font-extrabold text-forest-800">{loc.tiffins}</Text>
                </View>
                {loc.items.map((item) => (
                  <View key={item.customerId} className="flex-row border-t border-cream px-4 py-2.5">
                    <Text className="w-8 text-sm font-extrabold text-charcoal">{item.quantity}</Text>
                    <View className="flex-1">
                      <Text className="text-sm font-bold text-charcoal">{item.customerName}</Text>
                      {item.specialQuantity > 0 ? (
                        <Text className="text-xs font-bold text-flame-600">
                          ★ {item.specialQuantity} special thali
                        </Text>
                      ) : null}
                      {(item.itemLabels ?? []).length > 0 ? (
                        <Text className="text-xs font-bold text-flame-600">
                          + {(item.itemLabels ?? []).join(' · ')}
                        </Text>
                      ) : null}
                      {item.cookNote ? (
                        <Text className="text-xs font-bold text-flame-600">+ {item.cookNote}</Text>
                      ) : null}
                      {item.orderNote ? (
                        <Text className="text-xs font-bold text-forest-600">✎ {item.orderNote}</Text>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>
        )}

        {list && list.locations.length > 0 ? (
          <View className="mt-3" style={{ gap: 10 }}>
            <PrimaryButton label="📤  SEND TO COOK — WHATSAPP" variant="flame" compact onPress={sendText} />
            <PrimaryButton label="⬇︎  SHARE AS PDF" compact loading={buildingPdf} onPress={sendPdf} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
