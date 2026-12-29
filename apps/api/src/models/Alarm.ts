import { ALARM_REPEATS } from '@tiffino/shared';
import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

/** An owner alarm ("Post the poster on WhatsApp"). The server only stores it:
 *  every phone the owner is logged in on reads the list and rings locally. */
const alarmSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    notes: { type: String, default: '', trim: true },
    time: { type: String, required: true }, // 'HH:mm'
    repeat: { type: String, enum: ALARM_REPEATS, required: true },
    date: { type: String, default: null }, // YYYY-MM-DD, one-time alarms only
    weekdays: { type: [Number], default: [] }, // 0 = Sunday … 6 = Saturday
    enabled: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, required: true },
  },
  { timestamps: true },
);

export type AlarmDoc = HydratedDocument<InferSchemaType<typeof alarmSchema>>;
export const Alarm = model('Alarm', alarmSchema);
