import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

/** A monthly fixed cost (room rent, a gas cylinder…). Profit & loss spreads the
 *  amount evenly over the days of the month. A recurring cost applies to every
 *  month from `month` up to `endMonth` (null = still running). */
const fixedCostSchema = new Schema(
  {
    item: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 1 },
    month: { type: String, required: true }, // YYYY-MM (Asia/Kolkata)
    recurring: { type: Boolean, default: false },
    endMonth: { type: String, default: null },
    notes: { type: String, default: '', trim: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recordedByName: { type: String, required: true },
  },
  { timestamps: true },
);

fixedCostSchema.index({ month: 1 });

export type FixedCostDoc = HydratedDocument<InferSchemaType<typeof fixedCostSchema>>;
export const FixedCost = model('FixedCost', fixedCostSchema);
