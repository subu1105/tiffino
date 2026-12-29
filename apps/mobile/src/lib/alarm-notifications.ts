/**
 * Owner alarms ring from the phone itself: the list comes from the API and
 * every alarm is scheduled as a local notification, so it rings on time even
 * when the app is closed or there is no network. Each phone the owner is
 * logged in on does this for itself — that is how one alarm rings everywhere.
 */
import type { AlarmDTO } from '@tiffino/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const CHANNEL_ID = 'tiffino-alarms';

/** Local notifications need a real phone build; the web console has none. */
export const alarmsSupported = Platform.OS === 'android' || Platform.OS === 'ios';

if (alarmsSupported) {
  // Ring and show the banner even while the app is open.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Alarms',
    description: 'Alarms you set in TIFFINO',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    enableVibrate: true,
    vibrationPattern: [0, 600, 300, 600, 300, 600],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    // Ring at alarm volume rather than notification volume.
    audioAttributes: { usage: Notifications.AndroidAudioUsage.ALARM },
  });
}

/** True when the phone lets TIFFINO show notifications (asks once if undecided). */
export async function ensureAlarmPermission(): Promise<boolean> {
  if (!alarmsSupported) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function cancelAllAlarms(): Promise<void> {
  if (!alarmsSupported) return;
  await Notifications.cancelAllScheduledNotificationsAsync();
}

/** When a one-time alarm rings, in this phone's clock. */
export function alarmDateTime(alarm: Pick<AlarmDTO, 'date' | 'time'>): Date | null {
  if (!alarm.date) return null;
  const [y, m, d] = alarm.date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = alarm.time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

/** A one-time alarm whose moment has gone by. */
export function alarmIsPast(alarm: AlarmDTO, now: Date = new Date()): boolean {
  if (alarm.repeat !== 'once') return false;
  const at = alarmDateTime(alarm);
  return at === null || at.getTime() <= now.getTime();
}

export type AlarmSyncResult = 'unsupported' | 'no-permission' | 'ok';

/** Replace everything scheduled on this phone with the given alarm list. */
export async function syncAlarms(alarms: AlarmDTO[]): Promise<AlarmSyncResult> {
  if (!alarmsSupported) return 'unsupported';
  await Notifications.cancelAllScheduledNotificationsAsync();
  const active = alarms.filter((a) => a.enabled && !alarmIsPast(a));
  if (active.length === 0) return 'ok';
  if (!(await ensureAlarmPermission())) return 'no-permission';
  await ensureChannel();

  for (const alarm of active) {
    const [hour, minute] = alarm.time.split(':').map(Number) as [number, number];
    const content: Notifications.NotificationContentInput = {
      title: `⏰ ${alarm.title}`,
      body: alarm.notes || 'TIFFINO alarm',
      sound: 'default',
      priority: Notifications.AndroidNotificationPriority.MAX,
      vibrate: [0, 600, 300, 600, 300, 600],
      data: { screen: 'alarms', alarmId: alarm.id },
    };
    // 'alarmClock' rings at the exact minute where the phone allows exact
    // alarms; otherwise the system falls back to its best effort.
    const common = { channelId: CHANNEL_ID, delivery: 'alarmClock' as const };
    if (alarm.repeat === 'daily') {
      await Notifications.scheduleNotificationAsync({
        content,
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, ...common },
      });
    } else if (alarm.repeat === 'weekly') {
      for (const day of alarm.weekdays) {
        await Notifications.scheduleNotificationAsync({
          content,
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
            weekday: day + 1, // ours: 0 = Sunday · expo: 1 = Sunday
            hour,
            minute,
            ...common,
          },
        });
      }
    } else {
      const at = alarmDateTime(alarm);
      if (at) {
        await Notifications.scheduleNotificationAsync({
          content,
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...common },
        });
      }
    }
  }
  return 'ok';
}
