// Frontend-typer. Adskilt fra backend-modellerne, så id er en string her.

// Svar fra POST /habits/:id/complete
export type CompleteResult = {
  pointsAwarded: number; // point optjent ved denne gennemførsel
  streak: number;
  totalPoints: number; // brugerens samlede point efter gennemførslen
};

// Svar fra DELETE /habits/:id/complete
export type UndoResult = {
  pointsRemoved: number; // point trukket tilbage ved fortrydelsen
  streak: number;
  totalPoints: number; // brugerens samlede point efter fortrydelsen
};

// Svar fra POST /habits/:id/progress
export type ProgressResult = {
  progress: number; // dagens fremgang efter ændringen
  completedToday: boolean;
  streak: number;
  totalPoints: number | null; // nyt total, hvis vanen blev gennemført eller fortrudt, ellers null
};

export type Difficulty = "let" | "middel" | "svær";

// "amount" = man skriver selv mængden (fx 0,5 liter), "steps" = ét tryk pr. trin (fx 4 øvelser)
export type GoalMode = "amount" | "steps";

// Valgfrit mål for dagen. Når fremgangen når target, gennemføres vanen automatisk.
export type Goal = {
  mode: GoalMode;
  target: number;
  unit?: string; // fx "liter". Skal udfyldes ved mængde, valgfri ved trin.
};

// Samme felter som en vane fra backend (HabitModel)
export type Habit = {
  _id: string;
  userId: string;
  name: string;
  weekdays: number[]; // 0 = søndag … 6 = lørdag, samme som Date.getDay()
  difficulty: Difficulty;
  goal?: Goal; // mangler på almindelige "gjort"-vaner
  createdAt: string;
};

// En vane fra GET /habits, hvor backend også har regnet streak og dagens status ud
export type OverviewHabit = Habit & {
  streak: number;
  completedToday: boolean;
  progress: number; // dagens fremgang mod målet (0 for vaner uden mål)
};

// Det man sender ved oprettelse. Resten sætter backend selv.
export type NewHabit = Pick<Habit, "name" | "weekdays" | "difficulty" | "goal">;

// Det man sender ved redigering (US7). Kun de felter, der er ændret, skal med. goal: null fjerner målet.
export type HabitChanges = Partial<Omit<NewHabit, "goal">> & { goal?: Goal | null };
