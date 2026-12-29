import {
  WEEKDAY_SHORT_LABELS,
  formatAlarmTime,
  formatBusinessDate,
  todayBusinessDate,
  type AlarmDTO,
  type AlarmRepeat,
} from '@tiffino/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { CalendarSheet } from '@/components/calendar-sheet';
import { Chip } from '@/components/chip';
import { useConfirmSheet } from '@/components/confirm-sheet';
import { EmptyState } from '@/components/empty-state';
import { ErrorState, errorMessage } from '@/components/error-state';
import { LoadingList } from '@/components/loading-list';
import { PrimaryButton } from '@/components/primary-button';
import { Screen } from '@/components/screen';
import {
  alarmIsPast,
  alarmsSupported,
  ensureAlarmPermission,
} from '@/lib/alarm-notifications';
import { createAlarm, deleteAlarm, fetchAlarms, updateAlarm, type AlarmInput } from '@/lib/queries';
import { useAuth } from '@/providers/auth';
import { useToast } from '@/providers/toast';

function repeatLine(alarm: AlarmDTO): string {
  if (alarm.repeat === 'daily') return 'Every day';
  if (alarm.repeat === 'weekly') {
    return alarm.weekdays.length === 7
      ? 'Every day'
      : alarm.weekdays.map((d) => WEEKDAY_SHORT_LABELS[d]).join(', ');
  }
  return alarm.date ? `Once · ${formatBusinessDate(alarm.date)}` : 'Once';
}

function toInput(alarm: AlarmDTO, patch: Partial<AlarmInput> = {}): AlarmInput {
  return {
    title: alarm.title,
    notes: alarm.notes,
    time: alarm.time,
    repeat: alarm.repeat,
    date: alarm.date,
    weekdays: alarm.weekdays,
    enabled: alarm.enabled,
    ...patch,
  };
}

/** Owner alarms: set once, and it rings on every phone you are logged in on. */
export default function AlarmsScreen() {
  const { user } = useAuth();
  const toast = useToast();
  const sheet = useConfirmSheet();
  const queryClient = useQueryClient();
  const isOwner = user?.role === 'owner';
  const today = todayBusinessDate();

  const query = useQuery({ queryKey: ['alarms'], queryFn: fetchAlarms, enabled: isOwner });
  // Saving refetches ['alarms']; AlarmSync then re-schedules this phone.
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['alarms'] });

  // Is this phone allowed to ring? Asked once the screen opens.
  const [permission, setPermission] = useState<boolean | null>(null);
  useEffect(() => {
    if (!alarmsSupported || !isOwner) return;
    let active = true;
    void ensureAlarmPermission()
      .then((ok) => active && setPermission(ok))
      .catch(() => active && setPermission(false));
    return () => {
      active = false;
    };
  }, [isOwner]);

  /* ---------------- add / edit sheet ---------------- */

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AlarmDTO | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [hour, setHour] = useState('9');
  const [minute, setMinute] = useState('00');
  const [pm, setPm] = useState(false);
  const [repeat, setRepeat] = useState<AlarmRepeat>('daily');
  const [date, setDate] = useState(today);
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [pickingDate, setPickingDate] = useState(false);
  const [formError, setFormError] = useState('');

  const openForm = (alarm?: AlarmDTO) => {
    setEditing(alarm ?? null);
    setTitle(alarm?.title ?? '');
    setNotes(alarm?.notes ?? '');
    const [h, m] = (alarm?.time ?? '09:00').split(':').map(Number) as [number, number];
    setHour(String(h % 12 === 0 ? 12 : h % 12));
    setMinute(String(m).padStart(2, '0'));
    setPm(h >= 12);
    setRepeat(alarm?.repeat ?? 'daily');
    setDate(alarm?.date && alarm.date >= today ? alarm.date : today);
    setWeekdays(alarm && alarm.weekdays.length > 0 ? alarm.weekdays : [1, 2, 3, 4, 5, 6]);
    setFormError('');
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      const h = Number(hour);
      const m = Number(minute);
      if (!title.trim()) {
        setFormError('Write what the alarm is for.');
        throw new Error('validation');
      }
      if (!/^\d{1,2}$/.test(hour) || !/^\d{1,2}$/.test(minute) || h < 1 || h > 12 || m > 59) {
        setFormError('Time: hour 1–12 and minutes 00–59.');
        throw new Error('validation');
      }
      if (repeat === 'weekly' && weekdays.length === 0) {
        setFormError('Pick at least one day.');
        throw new Error('validation');
      }
      const hour24 = (h % 12) + (pm ? 12 : 0);
      const time = `${String(hour24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      if (repeat === 'once' && alarmIsPast({ repeat: 'once', date, time } as AlarmDTO)) {
        setFormError('That time has already passed — pick a later time or date.');
        throw new Error('validation');
      }
      setFormError('');
      const input: AlarmInput = {
        title: title.trim(),
        notes: notes.trim(),
        time,
        repeat,
        date: repeat === 'once' ? date : null,
        weekdays: repeat === 'weekly' ? weekdays : [],
        enabled: true,
      };
      return editing ? updateAlarm(editing.id, input) : createAlarm(input);
    },
    onSuccess: (saved) => {
      invalidate();
      toast.show(`Alarm set — ${formatAlarmTime(saved.time)}, ${repeatLine(saved).toLowerCase()}.`, 'success');
      setFormOpen(false);
    },
    onError: (err) => {
      if (err instanceof Error && err.message === 'validation') return;
      toast.show(errorMessage(err), 'error');
    },
  });

  const toggle = (alarm: AlarmDTO, enabled: boolean) => {
    void (async () => {
      // Show the new position at once; the server answer confirms it.
      queryClient.setQueryData<AlarmDTO[]>(['alarms'], (list) =>
        list?.map((a) => (a.id === alarm.id ? { ...a, enabled } : a)),
      );
      try {
        await updateAlarm(alarm.id, toInput(alarm, { enabled }));
      } catch (err) {
        toast.show(errorMessage(err), 'error');
      } finally {
        invalidate();
      }
    })();
  };

  const confirmDelete = (alarm: AlarmDTO) => {
    void (async () => {
      const ok = await sheet.confirm({
        title: 'Delete this alarm?',
        message: `${alarm.title} · ${formatAlarmTime(alarm.time)} · ${repeatLine(alarm)}`,
        cancelLabel: 'Keep it',
        confirmLabel: 'Delete',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await deleteAlarm(alarm.id);
        invalidate();
        toast.show('Alarm deleted.', 'success');
      } catch (err) {
        toast.show(errorMessage(err), 'error');
      }
    })();
  };

  if (!isOwner) {
    return (
      <Screen title="Alarms">
        <EmptyState title="Owner only" message="Alarms are set by the owner and ring on the owner's phones." />
      </Screen>
    );
  }

  const alarms = query.data ?? [];

  return (
    <Screen title="Alarms" subtitle="Set once — rings on every phone you are logged in on">
      <View className="mx-4 mt-2">
        <PrimaryButton label="+ NEW ALARM" variant="flame" compact onPress={() => openForm()} />
      </View>

      {!alarmsSupported ? (
        <View className="mx-4 mt-2 rounded-2xl border border-flame-200 bg-flame-50 p-3.5">
          <Text className="text-sm font-bold text-flame-800">Alarms ring on the phone app</Text>
          <Text className="mt-0.5 text-xs text-charcoal/70">
            You can set alarms here, but the browser cannot ring them. They ring on phones where
            the TIFFINO app is logged in as owner.
          </Text>
        </View>
      ) : permission === false ? (
        <Pressable
          onPress={() => void Linking.openSettings()}
          accessibilityRole="button"
          className="mx-4 mt-2 rounded-2xl border border-danger/30 bg-danger/10 p-3.5 active:opacity-80">
          <Text className="text-sm font-bold text-danger">Notifications are off on this phone</Text>
          <Text className="mt-0.5 text-xs text-charcoal/70">
            Alarms cannot ring here until you allow notifications for TIFFINO. Tap to open settings.
          </Text>
        </Pressable>
      ) : null}

      {query.isLoading ? (
        <View className="mt-4">
          <LoadingList rows={4} rowHeight={76} />
        </View>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <FlatList
          data={alarms}
          keyExtractor={(a) => a.id}
          contentContainerStyle={{ paddingTop: 10, paddingBottom: 32 }}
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
              title="No alarms yet"
              message="Add one — for example “Post the poster on WhatsApp” at 9:00 AM every day."
            />
          }
          ListFooterComponent={
            alarms.length > 0 ? (
              <Text className="mx-4 mt-2 text-[11px] leading-4 text-charcoal/50">
                An alarm set here reaches your other phones the next time TIFFINO is opened on them.
                It rings once with sound and vibration, like a notification.
              </Text>
            ) : undefined
          }
          renderItem={({ item: alarm }) => {
            const past = alarmIsPast(alarm);
            const live = alarm.enabled && !past;
            return (
              <View className="mx-4 mb-2 flex-row items-center rounded-2xl bg-white px-4 py-3">
                <Pressable
                  onPress={() => openForm(alarm)}
                  accessibilityRole="button"
                  accessibilityLabel={`${alarm.title}, ${formatAlarmTime(alarm.time)}. Edit`}
                  className="mr-2 flex-1">
                  <Text className={`text-2xl font-extrabold ${live ? 'text-forest-800' : 'text-charcoal/35'}`}>
                    {formatAlarmTime(alarm.time)}
                  </Text>
                  <Text
                    className={`mt-0.5 text-sm font-bold ${live ? 'text-charcoal' : 'text-charcoal/45'}`}
                    numberOfLines={1}>
                    {alarm.title}
                  </Text>
                  <Text className="mt-0.5 text-[11px] text-charcoal/55" numberOfLines={1}>
                    {repeatLine(alarm)}
                    {past ? ' · done' : ''}
                    {alarm.notes ? ` · ${alarm.notes}` : ''}
                  </Text>
                </Pressable>
                {past ? null : (
                  <Switch
                    value={alarm.enabled}
                    onValueChange={(v) => toggle(alarm, v)}
                    trackColor={{ false: '#d9d4cb', true: '#52977a' }}
                    thumbColor="#ffffff"
                    accessibilityLabel={`${alarm.title} on or off`}
                  />
                )}
                <Pressable
                  onPress={() => confirmDelete(alarm)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${alarm.title}`}
                  className="ml-2 h-10 w-10 items-center justify-center rounded-lg active:bg-danger/10">
                  <Text className="text-sm text-danger">🗑</Text>
                </Pressable>
              </View>
            );
          }}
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
            <Text className="text-lg font-extrabold text-forest-800">{editing ? 'Edit alarm' : 'New alarm'}</Text>

            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="What for — e.g. Post poster on WhatsApp"
              placeholderTextColor="#2B2D2F55"
              maxLength={80}
              className="mt-3 min-h-[52px] rounded-2xl bg-white px-4 text-base text-charcoal"
            />

            <Text className="mt-3 text-[10px] font-bold uppercase tracking-wider text-charcoal/45">Time</Text>
            <View className="mt-1.5 flex-row items-center" style={{ gap: 8 }}>
              <TextInput
                value={hour}
                onChangeText={(t) => setHour(t.replace(/\D/g, '').slice(0, 2))}
                keyboardType="number-pad"
                selectTextOnFocus
                accessibilityLabel="Hour"
                className="min-h-[56px] w-[72px] rounded-2xl bg-white text-center text-2xl font-extrabold text-charcoal"
              />
              <Text className="text-2xl font-extrabold text-charcoal/50">:</Text>
              <TextInput
                value={minute}
                onChangeText={(t) => setMinute(t.replace(/\D/g, '').slice(0, 2))}
                keyboardType="number-pad"
                selectTextOnFocus
                accessibilityLabel="Minutes"
                className="min-h-[56px] w-[72px] rounded-2xl bg-white text-center text-2xl font-extrabold text-charcoal"
              />
              <Chip label="AM" selected={!pm} onPress={() => setPm(false)} />
              <Chip label="PM" selected={pm} onPress={() => setPm(true)} />
            </View>

            <Text className="mt-3 text-[10px] font-bold uppercase tracking-wider text-charcoal/45">Repeat</Text>
            <View className="mt-1.5 flex-row flex-wrap" style={{ gap: 8 }}>
              <Chip label="Every day" selected={repeat === 'daily'} onPress={() => setRepeat('daily')} />
              <Chip label="Chosen days" selected={repeat === 'weekly'} onPress={() => setRepeat('weekly')} />
              <Chip label="Just once" selected={repeat === 'once'} onPress={() => setRepeat('once')} />
            </View>

            {repeat === 'weekly' ? (
              <View className="mt-2.5 flex-row flex-wrap" style={{ gap: 6 }}>
                {WEEKDAY_SHORT_LABELS.map((label, day) => {
                  const selected = weekdays.includes(day);
                  return (
                    <Pressable
                      key={label}
                      onPress={() =>
                        setWeekdays(selected ? weekdays.filter((d) => d !== day) : [...weekdays, day])
                      }
                      hitSlop={3}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      className={`min-h-[40px] min-w-[44px] items-center justify-center rounded-full border px-2.5 ${
                        selected ? 'border-flame-500 bg-flame-500' : 'border-forest-100 bg-white'
                      }`}>
                      <Text className={`text-xs font-bold ${selected ? 'text-white' : 'text-charcoal/75'}`}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {repeat === 'once' ? (
              <Pressable
                onPress={() => setPickingDate(true)}
                accessibilityRole="button"
                className="mt-2.5 min-h-[52px] justify-center rounded-2xl bg-white px-4">
                <Text className="text-[10px] font-bold uppercase tracking-wider text-charcoal/45">Date</Text>
                <Text className="mt-0.5 text-sm font-bold text-charcoal">{formatBusinessDate(date)}</Text>
              </Pressable>
            ) : null}

            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Note (optional)"
              placeholderTextColor="#2B2D2F55"
              maxLength={200}
              className="mt-2.5 min-h-[52px] rounded-2xl bg-white px-4 text-base text-charcoal"
            />
            {formError ? <Text className="mt-1.5 text-xs font-semibold text-danger">{formError}</Text> : null}

            <View className="mt-4">
              <PrimaryButton
                label={saveMutation.isPending ? 'SAVING…' : editing ? 'SAVE ALARM' : 'SET ALARM'}
                variant="flame"
                onPress={() => saveMutation.mutate()}
              />
            </View>

            <CalendarSheet
              visible={pickingDate}
              value={date}
              title="Alarm date"
              onClose={() => setPickingDate(false)}
              onPick={(d) => {
                setPickingDate(false);
                setDate(d);
              }}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </Screen>
  );
}
