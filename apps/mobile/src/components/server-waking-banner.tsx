import React, { useSyncExternalStore } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_URL, getServerState, subscribeServerWaking } from '@/lib/api';

/** Shown while the sleeping server boots (first open after a quiet spell), so
 *  the wait reads as "starting up" rather than a frozen app — and says so
 *  plainly when the server cannot be reached at all. */
export function ServerWakingBanner() {
  const state = useSyncExternalStore(subscribeServerWaking, getServerState, getServerState);
  const insets = useSafeAreaInsets();
  if (state === 'ok') return null;
  const unreachable = state === 'unreachable';
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      className={`absolute left-4 right-4 flex-row items-center rounded-2xl px-4 py-3 ${unreachable ? 'bg-danger' : 'bg-forest-800'}`}
      style={{ top: insets.top + 8, gap: 10, elevation: 10, zIndex: 50 }}>
      {unreachable ? null : <ActivityIndicator color="#FFF8F0" size="small" />}
      <View className="flex-1">
        <Text className="text-sm font-bold text-cream">
          {unreachable ? "Can't reach the server" : 'Starting the server…'}
        </Text>
        <Text className="text-xs text-cream/80">
          {unreachable
            ? `Check your internet. Server: ${API_URL.replace(/^https?:\/\//, '')}`
            : 'First load after a break can take up to a minute.'}
        </Text>
      </View>
    </View>
  );
}
