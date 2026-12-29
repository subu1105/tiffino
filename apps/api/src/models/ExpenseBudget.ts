import { EXPENSE_CATEGORIES } from '@tiffino/shared';
import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

/** The monthly spending limit for one expense category. It applies to every
 *  month until it is changed or removed. */
const expenseBudgetSchema = new Schema(
  {
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true, unique: true },
    amount: { type: Number, required: true, min: 1 },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedByName: { type: String, required: true },
  },
  { timestamps: true },
);

export type ExpenseBudgetDoc = HydratedDocument<InferSchemaType<typeof expenseBudgetSchema>>;
export const ExpenseBudget = model('ExpenseBudget', expenseBudgetSchema);
