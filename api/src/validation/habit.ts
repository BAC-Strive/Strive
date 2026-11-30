import { z } from "zod";
import { DIFFICULTIES } from "../models/habits";

const weekday = z
  .number("Dage skal være tal")
  .int("Dage skal være hele tal")
  .min(0, "Dage skal være mellem 0 og 6")
  .max(6, "Dage skal være mellem 0 og 6");

// Mål for dagen. Mængde: man skriver selv, hvor meget man har klaret (fx 0,5 af 2 liter).
// Trin: ét tryk pr. trin (fx 4 øvelser), så målet skal være et helt tal.
const goalSchema = z.discriminatedUnion(
  "mode",
  [
    z.object({
      mode: z.literal("amount"),
      target: z
        .number("Målet skal være et tal")
        .positive("Målet skal være over 0")
        .max(100000, "Målet må højst være 100.000"),
      unit: z
        .string("Enhed skal være en tekst")
        .trim()
        .min(1, "Enhed skal udfyldes")
        .max(20, "Enhed må højst være 20 tegn"),
    }),
    z.object({
      mode: z.literal("steps"),
      target: z
        .number("Antal trin skal være et tal")
        .int("Antal trin skal være et helt tal")
        .min(1, "Der skal være mindst 1 trin")
        .max(20, "Der må højst være 20 trin"),
      // Valgfri. En tom tekst gemmes ikke.
      unit: z
        .string("Enhed skal være en tekst")
        .trim()
        .max(20, "Enhed må højst være 20 tegn")
        .optional()
        .transform((unit) => unit || undefined),
    }),
  ],
  "Målet skal være mængde eller trin"
);

export const createHabitSchema = z.object(
  {
    name: z
      .string("Navn skal være en tekst")
      .trim()
      .min(1, "Navn skal udfyldes")
      .max(50, "Navn må højst være 50 tegn"),
    // 0 = søndag … 6 = lørdag, samme som Date.getDay()
    weekdays: z
      .array(weekday, "Dage skal være en liste af tal")
      .min(1, "Vælg mindst én dag")
      // Fjern dubletter og sortér, så [3, 1, 1] gemmes som [1, 3]
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    difficulty: z.enum(DIFFICULTIES, "Sværhedsgrad skal være let, middel eller svær"),
    goal: goalSchema.optional(),
  },
  "Ugyldigt input"
);

// Redigering (US7): samme regler som ved oprettelse, men alle felter er valgfrie,
// så man kun sender det, der er ændret. goal: null fjerner målet. Ukendte felter (fx userId) fjernes af zod.
export const updateHabitSchema = createHabitSchema
  .extend({ goal: goalSchema.nullable() })
  .partial()
  .refine((input) => Object.keys(input).length > 0, "Angiv mindst ét felt, der skal ændres");

// Fremgang: hvor meget der lægges til dagens fremgang. Et negativt tal trækker fra (ved fejltryk).
export const progressSchema = z.object(
  {
    amount: z
      .number("Mængden skal være et tal")
      .min(-100000, "Mængden må højst være 100.000")
      .max(100000, "Mængden må højst være 100.000")
      .refine((amount) => amount !== 0, "Mængden må ikke være 0"),
  },
  "Ugyldigt input"
);

export type Goal = z.infer<typeof goalSchema>;
export type CreateHabitInput = z.infer<typeof createHabitSchema>;
export type UpdateHabitInput = z.infer<typeof updateHabitSchema>;
