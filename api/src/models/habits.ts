import { Schema, model, InferSchemaType, Types } from "mongoose";

export const DIFFICULTIES = ["let", "middel", "svær"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

// "amount" = man skriver selv mængden (fx 0,5 liter), "steps" = ét tryk pr. trin (fx 4 øvelser)
export const GOAL_MODES = ["amount", "steps"] as const;
export type GoalMode = (typeof GOAL_MODES)[number];

// Valgfrit mål for dagen. Når dagens fremgang når target, gennemføres vanen automatisk.
const goalSchema = new Schema(
  {
    mode: { type: String, enum: GOAL_MODES, required: true },
    target: {
      type: Number,
      required: true,
      validate: { validator: (n: number) => n > 0, message: "target skal være over 0" },
    },
    unit: { type: String, trim: true, maxlength: 20 }, // fx "liter" eller "øvelser"
  },
  { _id: false },
);

const habitSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 50 },
    weekdays: {
      type: [Number],
      required: true,
      validate: {
        validator: (days: number[]) =>
          days.length > 0 && days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6),
        message: "weekdays skal indeholde mindst én dag mellem 0 og 6",
      },
    },
    difficulty: { type: String, enum: DIFFICULTIES, required: true },
    // Uden mål er vanen en almindelig "gjort"-vane
    goal: { type: goalSchema, required: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export type Habit = InferSchemaType<typeof habitSchema> & { _id: Types.ObjectId };
export const HabitModel = model("Habit", habitSchema);