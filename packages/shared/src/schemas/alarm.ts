import { z } from 'zod';
import { businessDateSchema } from './common';

export const ALARM_REPEATS = ['once', 'daily', 'weekly'] as const;
export type AlarmRepeat = (typeof ALARM_REPEATS)[number];

/** Sunday first, matching Date#getDay(). */
export const WEEKDAY_SHORT_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** An owner alarm. `once` needs a date, `weekly` needs at least one weekday. */
export const saveAlarmSchema = z
  .object({
    title: z.string().trim().min(1, 'What is this alarm for?').max(80),
    notes: z.string().trim().max(200).default(''),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm'),
    repeat: z.enum(ALARM_REPEATS),
    date: businessDateSchema.nullable().default(null),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).default([]),
    enabled: z.boolean().default(true),
  })
  .strict()
  .refine((v) => v.repeat !== 'once' || v.date !== null, {
    message: 'Pick a date for a one-time alarm',
    path: ['date'],
  })
  .refine((v) => v.repeat !== 'weekly' || v.weekdays.length > 0, {
    message: 'Pick at least one day',
    path: ['weekdays'],
  });
export type SaveAlarmInput = z.infer<typeof saveAlarmSchema>;

/** "07:30" → "7:30 AM". */
export function formatAlarmTime(time: string): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
