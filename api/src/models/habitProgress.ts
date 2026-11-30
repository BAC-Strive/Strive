import { Schema, model, InferSchemaType, Types } from "mongoose";

// Dagens fremgang på en vane med et mål (fx 1,5 af 2 liter). Ligger for sig selv og ikke i
// habitLogs, så streak, point og skjolde virker uændret: en log oprettes først, når målet nås.
const habitProgressSchema = new Schema({
  habitId: { type: Schema.Types.ObjectId, ref: "Habit", required: true },
  day: { type: Date, required: true }, // altid sat til dagens start (00:00), som completedAt i habitLogs
  amount: { type: Number, required: true, min: 0, default: 0 },
});

// Én fremgang pr. vane pr. dag
habitProgressSchema.index({ habitId: 1, day: 1 }, { unique: true });

export type HabitProgress = InferSchemaType<typeof habitProgressSchema> & { _id: Types.ObjectId };
export const HabitProgressModel = model("HabitProgress", habitProgressSchema);
