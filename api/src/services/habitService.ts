import { HabitModel } from "../models/habits";
import { HabitLogModel } from "../models/habitLogs";
import { HabitProgressModel } from "../models/habitProgress";
import {
  HabitNotFoundError,
  HabitAlreadyCompletedError,
  HabitNotCompletedError,
  HabitNotScheduledError,
  HabitHasNoGoalError,
  InvalidStepAmountError,
} from "../errors/habitErrors";
import type { CreateHabitInput, UpdateHabitInput } from "../validation/habit";
import { pointsFor, incrementPoints, decrementPoints } from "./pointsService";
import { PROTECTION_REASON_TEXT, protectionStatus } from "./rewardService";
import { calculate, isCompletedToday, includesDay, splitLogDates, startOfDay } from "./streakService";

export type CompleteResult = {
  pointsAwarded: number; // point optjent ved denne gennemførsel
  pointsRefunded: number; // prisen på et skjold, der blev refunderet (0 hvis dagen ikke var beskyttet)
  streak: number;
  totalPoints: number; // brugerens samlede point efter gennemførslen
};

export type UndoResult = {
  pointsRemoved: number; // point trukket tilbage ved fortrydelsen
  streak: number;
  totalPoints: number; // brugerens samlede point efter fortrydelsen
};

export type ProgressResult = {
  progress: number; // dagens fremgang efter ændringen
  completedToday: boolean;
  streak: number;
  totalPoints: number | null; // brugerens nye total, hvis vanen blev gennemført eller fortrudt, ellers null
};

// Runder til 2 decimaler, så fx 0,1 + 0,2 bliver 0,3 og ikke 0,30000000000000004
function roundAmount(amount: number): number {
  return Math.round(amount * 100) / 100;
}

// Henter brugerens vaner, nyeste først, med streak, dagens status og om et skjold kan købes (bruges af HabitCard)
export async function getOverview(userId: string) {
  const habits = await HabitModel.find({ userId }).sort({ createdAt: -1 }).lean();
  const habitIds = habits.map((h) => h._id);
  const today = new Date();

  // Henter alle vanernes logs i ét kald i stedet for ét kald pr. vane
  const logs = await HabitLogModel.find({ habitId: { $in: habitIds } })
    .select("habitId completedAt isProtected")
    .lean();

  // Dagens fremgang på vaner med et mål, også i ét kald
  const progressToday = await HabitProgressModel.find({ habitId: { $in: habitIds }, day: startOfDay(today) })
    .select("habitId amount")
    .lean();
  const progressByHabit = new Map(progressToday.map((p) => [String(p.habitId), p.amount]));

  // Samler logs pr. vane i ét gennemløb. String(), fordi ObjectId'er ikke kan sammenlignes med ===.
  const logsByHabit = new Map<string, typeof logs>();
  for (const log of logs) {
    const key = String(log.habitId);
    const list = logsByHabit.get(key);
    if (list) list.push(log);
    else logsByHabit.set(key, [log]);
  }

  return habits.map((habit) => {
    const { completedDates, protectedDates } = splitLogDates(logsByHabit.get(String(habit._id)) ?? []);
    const protection = protectionStatus({
      weekdays: habit.weekdays,
      difficulty: habit.difficulty,
      completedDates,
      protectedDates,
      today,
    });

    return {
      ...habit,
      streak: protection.streak,
      completedToday: isCompletedToday(completedDates, today),
      protectedToday: includesDay(protectedDates, today),
      scheduledToday: habit.weekdays.includes(today.getDay()),
      progress: progressByHabit.get(String(habit._id)) ?? 0, // 0 for vaner uden mål
      protection: {
        available: protection.available,
        cost: protection.cost,
        reason: protection.reason ? PROTECTION_REASON_TEXT[protection.reason] : null,
      },
    };
  });
}

// Opretter en vane (US6). Input er allerede valideret og renset af createHabitSchema.
export async function createHabit(userId: string, input: CreateHabitInput) {
  const habit = await HabitModel.create({ userId, ...input });
  return habit.toObject();
}

// Redigerer en vane (US7). Input er allerede valideret af updateHabitSchema, så kun de
// felter, der er sendt med, ændres. Gamle gennemførsler beholder de point, de gav.
// Dagens fremgang bliver stående, hvis målet ændres, og tæller mod det nye mål ved næste registrering.
export async function updateHabit(userId: string, habitId: string, input: UpdateHabitInput) {
  // goal: null betyder "fjern målet". $set kan ikke fjerne et felt, så det gøres med $unset.
  const { goal, ...rest } = input;
  const changes = goal === null ? rest : input;
  const update = {
    ...(Object.keys(changes).length > 0 ? { $set: changes } : {}),
    ...(goal === null ? { $unset: { goal: 1 } } : {}),
  };

  // userId i filteret sikrer, at man kun kan ændre sine egne vaner
  const habit = await HabitModel.findOneAndUpdate({ _id: habitId, userId }, update, {
    returnDocument: "after",
    runValidators: true,
  }).lean();
  if (!habit) {
    throw new HabitNotFoundError();
  }
  return habit;
}

// Sletter en vane og alle dens gennemførsler og fremgang (US9)
export async function deleteHabit(userId: string, habitId: string): Promise<void> {
  const habit = await HabitModel.findOne({ _id: habitId, userId });
  if (!habit) {
    throw new HabitNotFoundError();
  }

  await HabitLogModel.deleteMany({ habitId });
  await HabitProgressModel.deleteMany({ habitId });
  await HabitModel.deleteOne({ _id: habitId });
}

// Registrerer fremgang på en vane med et mål (fx +0,5 liter eller +1 trin). Et negativt tal trækker fra.
// Når fremgangen når målet, gennemføres vanen med completeHabit, så point, streak og skjolde virker som
// ved et almindeligt "gjort". Trækker man fra, så man kommer under målet, fortrydes gennemførslen.
export async function addProgress(userId: string, habitId: string, amount: number): Promise<ProgressResult> {
  const habit = await HabitModel.findOne({ _id: habitId, userId });
  if (!habit) {
    throw new HabitNotFoundError();
  }
  if (!habit.goal) {
    throw new HabitHasNoGoalError();
  }
  if (habit.goal.mode === "steps" && !Number.isInteger(amount)) {
    throw new InvalidStepAmountError();
  }

  const today = new Date();
  if (!habit.weekdays.includes(today.getDay())) {
    throw new HabitNotScheduledError();
  }

  // Lægger mængden til atomisk, så to hurtige tryk ikke overskriver hinanden. Pipelinen holder
  // fremgangen på mindst 0, og upsert opretter dagens fremgang første gang. "before" giver os den gamle værdi.
  const filter = { habitId, day: startOfDay(today) };
  const previous = await HabitProgressModel.findOneAndUpdate(
    filter,
    [{ $set: { amount: { $round: [{ $max: [0, { $add: [{ $ifNull: ["$amount", 0] }, amount] }] }, 2] } } }],
    { upsert: true, returnDocument: "before", updatePipeline: true },
  ).lean();
  const before = previous?.amount ?? 0;
  const progress = roundAmount(Math.max(0, before + amount));

  const reached = progress >= habit.goal.target;
  const completed = Boolean(
    await HabitLogModel.exists({ habitId, completedAt: filter.day, isProtected: { $ne: true } }),
  );

  // Kun den retning, man bevæger sig i, kan ændre status. Så fortrydes en vane, der er markeret som
  // gjort på anden vis, ikke, bare fordi man lægger lidt til.
  try {
    if (amount > 0 && reached && !completed) {
      const result = await completeHabit(userId, habitId);
      return { progress, completedToday: true, streak: result.streak, totalPoints: result.totalPoints };
    }
    if (amount < 0 && !reached && completed) {
      const result = await undoCompleteHabit(userId, habitId);
      return { progress, completedToday: false, streak: result.streak, totalPoints: result.totalPoints };
    }
  } catch (err) {
    // Et samtidigt kald har allerede gennemført eller fortrudt vanen, så status passer allerede
    if (err instanceof HabitAlreadyCompletedError || err instanceof HabitNotCompletedError) {
      return {
        progress,
        completedToday: err instanceof HabitAlreadyCompletedError,
        streak: await streakFor(habitId, habit.weekdays),
        totalPoints: null,
      };
    }
    // Ellers (fx pointene er brugt) sættes fremgangen tilbage, så den passer med, om vanen er gennemført
    await HabitProgressModel.updateOne(filter, { $set: { amount: before } });
    throw err;
  }

  return { progress, completedToday: completed, streak: await streakFor(habitId, habit.weekdays), totalPoints: null };
}

// Regner vanens streak ud fra dens logs (gennemførte dage og skjolde)
async function streakFor(habitId: string, weekdays: number[]): Promise<number> {
  const logs = await HabitLogModel.find({ habitId }).select("completedAt isProtected").lean();
  const { completedDates, protectedDates } = splitLogDates(logs);
  return calculate(completedDates, weekdays, new Date(), protectedDates);
}

// Gennemfører en vane for i dag: opretter loggen, lægger point til og regner streaken ud.
// Er dagen beskyttet med et skjold, bliver skjoldet til en gennemførsel, og skjoldets pris refunderes.
// Antagelse (MVP): "i dag" er serverens dag (startOfDay bruger serverens tidszone).
// En vane kan kun gennemføres på de ugedage, der står i weekdays.
export async function completeHabit(userId: string, habitId: string): Promise<CompleteResult> {
  const habit = await HabitModel.findOne({ _id: habitId, userId });
  if (!habit) {
    throw new HabitNotFoundError();
  }

  const today = new Date();
  if (!habit.weekdays.includes(today.getDay())) {
    throw new HabitNotScheduledError();
  }

  const pointsAwarded = pointsFor(habit.difficulty);

  // Findes der et skjold i dag, gøres det om til en gennemførsel (atomisk). "before" giver os skjoldets pris.
  const shield = await HabitLogModel.findOneAndUpdate(
    { habitId, completedAt: startOfDay(today), isProtected: true },
    { isProtected: false, pointsAwarded, pointsSpent: 0 },
    { returnDocument: "before" },
  );
  const pointsRefunded = shield?.pointsSpent ?? 0;

  let createdId;
  if (!shield) {
    try {
      const log = await HabitLogModel.create({ habitId, completedAt: startOfDay(today), pointsAwarded });
      createdId = log._id;
    } catch (err) {
      // 11000 = brud på det unikke indeks (habitId + completedAt), dvs. allerede gennemført i dag
      if ((err as { code?: number }).code === 11000) {
        throw new HabitAlreadyCompletedError();
      }
      throw err;
    }
  }

  let totalPoints: number;
  try {
    totalPoints = await incrementPoints(userId, pointsAwarded + pointsRefunded);
  } catch (err) {
    // Vi har ikke transaktioner på en enkelt MongoDB-server. Ændringen rulles tilbage, så brugeren
    // ikke mister point og kan prøve igen (ellers ville det give 409).
    if (shield) {
      await HabitLogModel.updateOne(
        { _id: shield._id },
        { isProtected: true, pointsAwarded: 0, pointsSpent: pointsRefunded },
      );
    } else {
      await HabitLogModel.deleteOne({ _id: createdId });
    }
    throw err;
  }

  const streak = await streakFor(habitId, habit.weekdays);

  return { pointsAwarded, pointsRefunded, streak, totalPoints };
}

// Fortryder dagens gennemførsel (US8): sletter loggen og trækker de point tilbage, den gav.
// Et skjold er ikke en gennemførsel og røres ikke. Er gennemførslen opstået af et skjold, bliver
// refunderingen stående, og dagen er bagefter ubeskyttet.
export async function undoCompleteHabit(userId: string, habitId: string): Promise<UndoResult> {
  const habit = await HabitModel.findOne({ _id: habitId, userId });
  if (!habit) {
    throw new HabitNotFoundError();
  }

  // findOneAndDelete er atomisk, så to fortryd-kald samtidig ikke begge trækker point fra
  const log = await HabitLogModel.findOneAndDelete({
    habitId,
    completedAt: startOfDay(new Date()),
    isProtected: { $ne: true },
  });
  if (!log) {
    throw new HabitNotCompletedError();
  }

  let totalPoints: number;
  try {
    totalPoints = await decrementPoints(userId, log.pointsAwarded);
  } catch (err) {
    // Samme princip som i completeHabit: loggen lægges tilbage, så point og log passer sammen
    await HabitLogModel.create({
      habitId,
      completedAt: log.completedAt,
      pointsAwarded: log.pointsAwarded,
    });
    throw err;
  }

  const streak = await streakFor(habitId, habit.weekdays);

  return { pointsRemoved: log.pointsAwarded, streak, totalPoints };
}
