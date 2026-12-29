import { useQuery } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import { alarmsSupported, cancelAllAlarms, syncAlarms } from '@/lib/alarm-notifications';
import { fetchAlarms } from '@/lib/queries';
import { useAuth } from '@/providers/auth';

function NativeAlarmSync() {
  const { status, user } = useAuth();
  const router = useRouter();
  const isOwner = status === 'authenticated' && user?.role === 'owner';

  // Re-read on every app open / return to the app, so an alarm set on another
  // phone reaches this one.
  const alarmsQuery = useQuery({
    queryKey: ['alarms'],
    queryFn: fetchAlarms,
    enabled: isOwner,
    staleTime: 0,
  });

  useEffect(() => {
    if (status === 'loading') return;
    if (!isOwner) {
      // Logged out, or a staff login: nothing may ring on this phone.
      void cancelAllAlarms().catch(() => {});
      return;
    }
    if (alarmsQuery.data) void syncAlarms(alarmsQuery.data).catch(() => {});
  }, [status, isOwner, alarmsQuery.data]);

  // Tapping the notification opens the Alarms screen.
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const request = response?.notification.request;
    if (!request || !isOwner || request.content.data?.screen !== 'alarms') return;
    if (handled.current === request.identifier) return;
    handled.current = request.identifier;
    router.push('/alarms');
  }, [response, isOwner, router]);

  return null;
}

/** Keeps this phone's scheduled alarms equal to the owner's alarm list. */
export function AlarmSync() {
  return alarmsSupported ? <NativeAlarmSync /> : null;
}
