import { EXPENSE_CATEGORIES, EXPENSE_UNITS } from '@tiffino/shared';
import { Schema, model, type InferSchemaType, type HydratedDocument } from 'mongoose';

/** The item list: things bought again and again (Tamatar · Sabzi · kg), saved
 *  once so the add-expense form can be filled with one tap. */
const expenseItemSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    /** Lower-cased name — "Tamatar" and "tamatar " are one item. */
    key: { type: String, required: true, unique: true },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    unit: { type: String, enum: [...EXPENSE_UNITS, null], default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, required: true },
  },
  { timestamps: true },
);

export type ExpenseItemDoc = HydratedDocument<InferSchemaType<typeof expenseItemSchema>>;
export const ExpenseItem = model('ExpenseItem', expenseItemSchema);
