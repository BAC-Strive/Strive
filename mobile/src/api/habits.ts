import { request } from "./client";
import type {
  CompleteResult,
  Habit,
  HabitChanges,
  NewHabit,
  OverviewHabit,
  ProgressResult,
  UndoResult,
} from "../types/habit";

// Henter brugerens vaner med streak og dagens status, nyeste først
export function getHabits(): Promise<OverviewHabit[]> {
  return request<OverviewHabit[]>("/habits");
}

// Opretter en vane og returnerer den gemte vane (US6)
export function createHabit(habit: NewHabit): Promise<Habit> {
  return request<Habit>("/habits", { method: "POST", body: habit });
}

// Redigerer en vane og returnerer den opdaterede vane (US7)
// Fejl: 400 ved ugyldigt input | 404 "Vanen findes ikke"
export function updateHabit(id: string, changes: HabitChanges): Promise<Habit> {
  return request<Habit>(`/habits/${encodeURIComponent(id)}`, { method: "PATCH", body: changes });
}

// Sletter en vane og alle dens gennemførsler (US9)
export function deleteHabit(id: string): Promise<void> {
  return request<void>(`/habits/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// 201 { pointsAwarded, streak, totalPoints }
// Fejl: 400 "Vanen skal ikke gennemføres i dag" | 404 "Vanen findes ikke" | 409 "Vanen er allerede gennemført i dag"
export function completeHabit(habitId: string): Promise<CompleteResult> {
  return request<CompleteResult>(`/habits/${encodeURIComponent(habitId)}/complete`, {
    method: "POST",
  });
}

// Lægger amount til dagens fremgang på en vane med et mål (fx 0.5 liter eller 1 trin). Negativ trækker fra.
// Når målet nås, gennemfører backend vanen automatisk.
// 200 { progress, completedToday, streak, totalPoints }
// Fejl: 400 "Vanen har ikke et mål" | 400 "Vanen skal ikke gennemføres i dag" | 404 "Vanen findes ikke"
// | 409 "Du har ikke point nok til at fortryde gennemførslen"
export function addProgress(habitId: string, amount: number): Promise<ProgressResult> {
  return request<ProgressResult>(`/habits/${encodeURIComponent(habitId)}/progress`, {
    method: "POST",
    body: { amount },
  });
}

// Fortryder dagens gennemførsel og trækker pointene tilbage.
// 200 { pointsRemoved, streak, totalPoints }
// Fejl: 404 "Vanen findes ikke" | 409 "Vanen er ikke gennemført i dag"
export function undoCompleteHabit(habitId: string): Promise<UndoResult> {
  return request<UndoResult>(`/habits/${encodeURIComponent(habitId)}/complete`, {
    method: "DELETE",
  });
}
