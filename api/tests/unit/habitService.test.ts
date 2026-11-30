import { Types } from "mongoose";
import * as habitService from "../../src/services/habitService";
import { HabitModel } from "../../src/models/habits";
import { HabitLogModel } from "../../src/models/habitLogs";
import { HabitProgressModel } from "../../src/models/habitProgress";
import {
  HabitNotFoundError,
  HabitAlreadyCompletedError,
  HabitNotCompletedError,
  HabitNotScheduledError,
  HabitHasNoGoalError,
  InvalidStepAmountError,
} from "../../src/errors/habitErrors";
import { PointsAlreadySpentError } from "../../src/errors/pointsErrors";
import { incrementPoints, decrementPoints } from "../../src/services/pointsService";
import { startOfDay } from "../../src/services/streakService";

// incrementPoints og decrementPoints mockes, så testene ikke rører brugermodellen. pointsFor er uændret.
jest.mock("../../src/services/pointsService", () => ({
  ...jest.requireActual("../../src/services/pointsService"),
  incrementPoints: jest.fn(),
  decrementPoints: jest.fn(),
}));
const incrementPointsMock = incrementPoints as jest.Mock;
const decrementPointsMock = decrementPoints as jest.Mock;

// Erstatter databasedelen af modellerne med mocks. Resten af filerne, fx DIFFICULTIES, er uændret.
jest.mock("../../src/models/habits", () => ({
  ...jest.requireActual("../../src/models/habits"),
  HabitModel: {
    find: jest.fn(),
    create: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    deleteOne: jest.fn(),
  },
}));

jest.mock("../../src/models/habitLogs", () => ({
  ...jest.requireActual("../../src/models/habitLogs"),
  HabitLogModel: {
    deleteMany: jest.fn(),
    deleteOne: jest.fn(),
    create: jest.fn(),
    find: jest.fn(),
    findOneAndDelete: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
    exists: jest.fn(),
  },
}));

jest.mock("../../src/models/habitProgress", () => ({
  ...jest.requireActual("../../src/models/habitProgress"),
  HabitProgressModel: {
    find: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn(),
    deleteMany: jest.fn(),
  },
}));

// Fortæller TypeScript, at metoderne nu er mocks, så vi kan bruge fx mockResolvedValue
const habitModel = HabitModel as unknown as Record<
  "find" | "create" | "findOne" | "findOneAndUpdate" | "deleteOne",
  jest.Mock
>;
const habitLogModel = HabitLogModel as unknown as Record<
  "deleteMany" | "deleteOne" | "create" | "find" | "findOneAndDelete" | "findOneAndUpdate" | "updateOne" | "exists",
  jest.Mock
>;
const habitProgressModel = HabitProgressModel as unknown as Record<
  "find" | "findOneAndUpdate" | "updateOne" | "deleteMany",
  jest.Mock
>;

const userId = new Types.ObjectId().toString();
const habitId = new Types.ObjectId().toString();
const input = { name: "Løb en tur", weekdays: [1, 3], difficulty: "middel" as const };

// find(...).sort(...).lean() er en kæde, så mocken skal returnere objekter med sort og lean
function mockFind(result: unknown) {
  const lean = jest.fn().mockResolvedValue(result);
  const sort = jest.fn().mockReturnValue({ lean });
  habitModel.find.mockReturnValue({ sort });
  return sort;
}

// HabitLogModel.find(...).select(...).lean() er også en kæde
function mockLogFind(result: unknown) {
  const lean = jest.fn().mockResolvedValue(result);
  habitLogModel.find.mockReturnValue({ select: jest.fn().mockReturnValue({ lean }) });
}

// HabitProgressModel.find(...).select(...).lean() bruges af getOverview til dagens fremgang
function mockProgressFind(result: unknown) {
  const lean = jest.fn().mockResolvedValue(result);
  habitProgressModel.find.mockReturnValue({ select: jest.fn().mockReturnValue({ lean }) });
}

// Fast tidspunkt (fredag 16. okt. 2026 kl. 12) for alle tests. Servicen bruger new Date(),
// så uden et fast ur kunne testene fejle tilfældigt, hvis de køres lige omkring midnat.
const FIXED_NOW = new Date(2026, 9, 16, 12, 0);

// Nulstiller alle mocks og fryser uret, så testene ikke påvirker hinanden
beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers({ now: FIXED_NOW });
  // Ingen fremgang som udgangspunkt. Tests, der har brug for fremgang, overstyrer den.
  mockProgressFind([]);
});

// Slår det faste ur fra igen efter hver test
afterEach(() => {
  jest.useRealTimers();
});

describe("getOverview", () => {
  it("henter kun brugerens egne vaner, nyeste først", async () => {
    const sort = mockFind([{ _id: habitId, userId, ...input }]);
    mockLogFind([]);

    await habitService.getOverview(userId);

    expect(habitModel.find).toHaveBeenCalledWith({ userId });
    expect(sort).toHaveBeenCalledWith({ createdAt: -1 });
  });

  it("henter logs for alle vanerne i ét kald", async () => {
    const otherId = new Types.ObjectId().toString();
    mockFind([{ _id: habitId, userId, ...input }, { _id: otherId, userId, ...input }]);
    mockLogFind([]);

    await habitService.getOverview(userId);

    expect(habitLogModel.find).toHaveBeenCalledTimes(1);
    expect(habitLogModel.find).toHaveBeenCalledWith({ habitId: { $in: [habitId, otherId] } });
  });

  it("lægger streak og completedToday på hver vane", async () => {
    const otherId = new Types.ObjectId().toString();
    const everyDay = [0, 1, 2, 3, 4, 5, 6];
    mockFind([
      { _id: habitId, userId, ...input, weekdays: everyDay },
      { _id: otherId, userId, ...input, weekdays: everyDay },
    ]);
    // Kun den første vane er gennemført i dag
    mockLogFind([{ habitId, completedAt: new Date() }]);

    const result = await habitService.getOverview(userId);

    expect(result[0]).toMatchObject({ _id: habitId, streak: 1, completedToday: true });
    expect(result[1]).toMatchObject({ _id: otherId, streak: 0, completedToday: false });
  });

  it("lægger dagens fremgang på hver vane og 0, hvis der ingen er", async () => {
    const otherId = new Types.ObjectId().toString();
    mockFind([{ _id: habitId, userId, ...input }, { _id: otherId, userId, ...input }]);
    mockLogFind([]);
    mockProgressFind([{ habitId, amount: 1.5 }]);

    const result = await habitService.getOverview(userId);

    // Kun dagens fremgang hentes, for alle vanerne i ét kald
    expect(habitProgressModel.find).toHaveBeenCalledWith({
      habitId: { $in: [habitId, otherId] },
      day: startOfDay(FIXED_NOW),
    });
    expect(result[0]).toMatchObject({ _id: habitId, progress: 1.5 });
    expect(result[1]).toMatchObject({ _id: otherId, progress: 0 });
  });
});

describe("createHabit", () => {
  it("gemmer vanen på brugeren og returnerer den", async () => {
    const saved = { _id: habitId, userId, ...input };
    habitModel.create.mockResolvedValue({ toObject: () => saved });

    const result = await habitService.createHabit(userId, input);

    expect(habitModel.create).toHaveBeenCalledWith({ userId, ...input });
    expect(result).toEqual(saved);
  });
});

describe("updateHabit", () => {
  // findOneAndUpdate(...).lean() er en kæde, så mocken skal returnere et objekt med lean
  function mockUpdate(result: unknown) {
    habitModel.findOneAndUpdate.mockReturnValue({ lean: jest.fn().mockResolvedValue(result) });
  }

  it("ændrer kun de sendte felter på brugerens egen vane og returnerer den (US7)", async () => {
    const updated = { _id: habitId, userId, ...input, name: "Nyt navn" };
    mockUpdate(updated);

    const result = await habitService.updateHabit(userId, habitId, { name: "Nyt navn" });

    // userId i filteret er det, der forhindrer, at man ændrer andres vaner
    expect(habitModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: habitId, userId },
      { $set: { name: "Nyt navn" } },
      { returnDocument: "after", runValidators: true },
    );
    expect(result).toEqual(updated);
  });

  it("kaster HabitNotFoundError, hvis vanen ikke findes eller tilhører en anden", async () => {
    mockUpdate(null);

    await expect(habitService.updateHabit(userId, habitId, { name: "Nyt navn" })).rejects.toThrow(
      HabitNotFoundError,
    );
  });

  it("rører ikke vanens logs, så gamle gennemførsler beholder deres point", async () => {
    mockUpdate({ _id: habitId, userId, ...input, difficulty: "svær" });

    await habitService.updateHabit(userId, habitId, { difficulty: "svær" });

    expect(habitLogModel.updateOne).not.toHaveBeenCalled();
    expect(habitLogModel.deleteMany).not.toHaveBeenCalled();
  });

  it("fjerner målet med $unset, når goal er null", async () => {
    mockUpdate({ _id: habitId, userId, ...input });

    await habitService.updateHabit(userId, habitId, { name: "Nyt navn", goal: null });

    expect(habitModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: habitId, userId },
      { $set: { name: "Nyt navn" }, $unset: { goal: 1 } },
      { returnDocument: "after", runValidators: true },
    );
  });

  it("bruger kun $unset, når målet er det eneste, der ændres", async () => {
    mockUpdate({ _id: habitId, userId, ...input });

    await habitService.updateHabit(userId, habitId, { goal: null });

    // Et tomt $set ville give en fejl i MongoDB
    expect(habitModel.findOneAndUpdate.mock.calls[0][1]).toEqual({ $unset: { goal: 1 } });
  });
});

describe("deleteHabit", () => {
  it("sletter vanens logs og derefter vanen (US9)", async () => {
    habitModel.findOne.mockResolvedValue({ _id: habitId, userId });

    await habitService.deleteHabit(userId, habitId);

    expect(habitLogModel.deleteMany).toHaveBeenCalledWith({ habitId });
    expect(habitModel.deleteOne).toHaveBeenCalledWith({ _id: habitId });
  });

  it("sletter også vanens fremgang", async () => {
    habitModel.findOne.mockResolvedValue({ _id: habitId, userId });

    await habitService.deleteHabit(userId, habitId);

    expect(habitProgressModel.deleteMany).toHaveBeenCalledWith({ habitId });
  });

  it("sletter logs før vanen", async () => {
    habitModel.findOne.mockResolvedValue({ _id: habitId, userId });

    await habitService.deleteHabit(userId, habitId);

    const logsDeletedAt = habitLogModel.deleteMany.mock.invocationCallOrder[0];
    const habitDeletedAt = habitModel.deleteOne.mock.invocationCallOrder[0];
    expect(logsDeletedAt).toBeLessThan(habitDeletedAt);
  });

  // userId i filteret er det, der forhindrer, at man sletter andres vaner
  it("leder kun efter vanen blandt brugerens egne", async () => {
    habitModel.findOne.mockResolvedValue({ _id: habitId, userId });

    await habitService.deleteHabit(userId, habitId);

    expect(habitModel.findOne).toHaveBeenCalledWith({ _id: habitId, userId });
  });

  it("kaster HabitNotFoundError og sletter intet, hvis vanen ikke findes eller tilhører en anden", async () => {
    habitModel.findOne.mockResolvedValue(null);

    await expect(habitService.deleteHabit(userId, habitId)).rejects.toThrow(HabitNotFoundError);

    expect(habitLogModel.deleteMany).not.toHaveBeenCalled();
    expect(habitModel.deleteOne).not.toHaveBeenCalled();
  });
});

describe("addProgress", () => {
  const allDays = [0, 1, 2, 3, 4, 5, 6];
  const water = {
    _id: habitId,
    userId,
    name: "Drik vand",
    weekdays: allDays,
    difficulty: "let",
    goal: { mode: "amount", target: 2, unit: "liter" },
  };
  const workout = { ...water, name: "Træn", goal: { mode: "steps", target: 4, unit: "øvelser" } };
  const day = startOfDay(FIXED_NOW);

  // findOneAndUpdate(...).lean() giver fremgangen, som den var før ændringen (null første gang i dag)
  function mockPrevious(amount: number | null) {
    const lean = jest.fn().mockResolvedValue(amount === null ? null : { amount });
    habitProgressModel.findOneAndUpdate.mockReturnValue({ lean });
  }

  // Er vanen allerede gennemført i dag? (en log, der ikke er et skjold)
  function mockCompleted(completed: boolean) {
    habitLogModel.exists.mockResolvedValue(completed ? { _id: new Types.ObjectId() } : null);
  }

  it("lægger mængden til dagens fremgang uden at gennemføre, når målet ikke er nået", async () => {
    habitModel.findOne.mockResolvedValue(water);
    mockPrevious(1);
    mockCompleted(false);
    mockLogFind([]);

    const result = await habitService.addProgress(userId, habitId, 0.5);

    expect(habitProgressModel.findOneAndUpdate).toHaveBeenCalledWith({ habitId, day }, expect.any(Array), {
      upsert: true,
      returnDocument: "before",
      updatePipeline: true,
    });
    expect(result).toEqual({ progress: 1.5, completedToday: false, streak: 0, totalPoints: null });
    expect(habitLogModel.create).not.toHaveBeenCalled();
  });

  it("starter fra 0 første gang i dag", async () => {
    habitModel.findOne.mockResolvedValue(water);
    mockPrevious(null);
    mockCompleted(false);
    mockLogFind([]);

    const result = await habitService.addProgress(userId, habitId, 0.5);

    expect(result.progress).toBe(0.5);
  });

  it("gennemfører vanen og giver point, når målet nås", async () => {
    habitModel.findOne.mockResolvedValue(water);
    mockPrevious(1.5);
    mockCompleted(false);
    habitLogModel.create.mockResolvedValue({ _id: new Types.ObjectId() });
    incrementPointsMock.mockResolvedValue(60);
    mockLogFind([{ completedAt: day }]);

    const result = await habitService.addProgress(userId, habitId, 0.5);

    expect(habitLogModel.create).toHaveBeenCalledWith({ habitId, completedAt: day, pointsAwarded: 10 });
    expect(incrementPointsMock).toHaveBeenCalledWith(userId, 10);
    expect(result).toEqual({ progress: 2, completedToday: true, streak: 1, totalPoints: 60 });
  });

  it("gennemfører en trin-vane på det sidste trin", async () => {
    habitModel.findOne.mockResolvedValue(workout);
    mockPrevious(3);
    mockCompleted(false);
    habitLogModel.create.mockResolvedValue({ _id: new Types.ObjectId() });
    incrementPointsMock.mockResolvedValue(60);
    mockLogFind([{ completedAt: day }]);

    const result = await habitService.addProgress(userId, habitId, 1);

    expect(result).toMatchObject({ progress: 4, completedToday: true });
  });

  it("gennemfører ikke igen, hvis vanen allerede er gennemført", async () => {
    habitModel.findOne.mockResolvedValue(water);
    mockPrevious(2);
    mockCompleted(true);
    mockLogFind([{ completedAt: day }]);

    const result = await habitService.addProgress(userId, habitId, 0.5);

    expect(habitLogModel.create).not.toHaveBeenCalled();
    expect(result).toEqual({ progress: 2.5, completedToday: true, streak: 1, totalPoints: null });
  });

  it("fortryder gennemførslen og trækker pointene fra, når man trækker fra og kommer under målet", async () => {
    habitModel.findOne.mockResolvedValue(water);
    mockPrevious(2);
    mockCompleted(true);
    habitLogModel.findOneAndDelete.mockResolvedValue({ completedAt: day, pointsAwarded: 10 });
    decrementPointsMock.mockResolvedValue(50);
    mockLogFind([]);

    const result = await habitService.addProgress(userId, habitId, -0.5);

    expect(decrementPointsMock).toHaveBeenCalledWith(userId, 10);
    expect(result).toEqual({ progress: 1.5, completedToday: false, streak: 0, totalPoints: 50 });
  });

  it("fortryder ikke en vane, der er gennemført, når man lægger til under målet", async () => {
    habitModel.findOne.mockResolvedValue(water);
    mockPrevious(0);
    mockCompleted(true);
    mockLogFind([{ completedAt: day }]);

    const result = await habitService.addProgress(userId, habitId, 0.5);

    expect(habitLogModel.findOneAndDelete).not.toHaveBeenCalled();
    expect(result.completedToday).toBe(true);
  });

  it("sætter fremgangen tilbage og sender fejlen videre, hvis pointene er brugt", async () => {
    habitModel.findOne.mockResolvedValue(water);
    mockPrevious(2);
    mockCompleted(true);
    habitLogModel.findOneAndDelete.mockResolvedValue({ completedAt: day, pointsAwarded: 10 });
    decrementPointsMock.mockRejectedValue(new PointsAlreadySpentError());

    await expect(habitService.addProgress(userId, habitId, -1)).rejects.toThrow(PointsAlreadySpentError);

    expect(habitProgressModel.updateOne).toHaveBeenCalledWith({ habitId, day }, { $set: { amount: 2 } });
  });

  it("kaster HabitNotFoundError, hvis vanen ikke findes eller tilhører en anden", async () => {
    habitModel.findOne.mockResolvedValue(null);

    await expect(habitService.addProgress(userId, habitId, 1)).rejects.toThrow(HabitNotFoundError);

    expect(habitModel.findOne).toHaveBeenCalledWith({ _id: habitId, userId });
    expect(habitProgressModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("kaster HabitHasNoGoalError, hvis vanen ikke har et mål", async () => {
    habitModel.findOne.mockResolvedValue({ ...water, goal: undefined });

    await expect(habitService.addProgress(userId, habitId, 1)).rejects.toThrow(HabitHasNoGoalError);

    expect(habitProgressModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("kaster InvalidStepAmountError ved et halvt trin", async () => {
    habitModel.findOne.mockResolvedValue(workout);

    await expect(habitService.addProgress(userId, habitId, 0.5)).rejects.toThrow(InvalidStepAmountError);

    expect(habitProgressModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it("kaster HabitNotScheduledError, hvis vanen ikke er planlagt i dag", async () => {
    const notToday = allDays.filter((d) => d !== FIXED_NOW.getDay());
    habitModel.findOne.mockResolvedValue({ ...water, weekdays: notToday });

    await expect(habitService.addProgress(userId, habitId, 0.5)).rejects.toThrow(HabitNotScheduledError);

    expect(habitProgressModel.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe("completeHabit", () => {
  const allDays = [0, 1, 2, 3, 4, 5, 6];
  const habit = { _id: habitId, userId, name: "Løb en tur", weekdays: allDays, difficulty: "middel" };

  // create returnerer den gemte log, som servicen læser _id fra. Tests, der tester fejl, overstyrer den.
  beforeEach(() => {
    habitLogModel.create.mockResolvedValue({ _id: new Types.ObjectId() });
  });

  // find(...).select(...).lean() er en kæde, så mocken skal returnere objekter med select og lean
  function mockLogs(dates: Date[]) {
    const lean = jest.fn().mockResolvedValue(dates.map((completedAt) => ({ completedAt })));
    const select = jest.fn().mockReturnValue({ lean });
    habitLogModel.find.mockReturnValue({ select });
  }

  function today() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }

  it("opretter en log for i dag med vanens point", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    incrementPointsMock.mockResolvedValue(20);
    mockLogs([today()]);

    await habitService.completeHabit(userId, habitId);

    expect(habitLogModel.create).toHaveBeenCalledWith({
      habitId,
      completedAt: today(),
      pointsAwarded: 20,
    });
  });

  it("lægger vanens point til brugeren og returnerer pointsAwarded, pointsRefunded, streak og totalPoints", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    incrementPointsMock.mockResolvedValue(70);
    mockLogs([today()]);

    const result = await habitService.completeHabit(userId, habitId);

    expect(incrementPointsMock).toHaveBeenCalledWith(userId, 20);
    expect(result).toEqual({ pointsAwarded: 20, pointsRefunded: 0, streak: 1, totalPoints: 70 });
  });

  it("leder kun efter vanen blandt brugerens egne", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    incrementPointsMock.mockResolvedValue(20);
    mockLogs([today()]);

    await habitService.completeHabit(userId, habitId);

    expect(habitModel.findOne).toHaveBeenCalledWith({ _id: habitId, userId });
  });

  it("kaster HabitNotFoundError og gør intet, hvis vanen ikke findes eller tilhører en anden", async () => {
    habitModel.findOne.mockResolvedValue(null);

    await expect(habitService.completeHabit(userId, habitId)).rejects.toThrow(HabitNotFoundError);

    expect(habitLogModel.create).not.toHaveBeenCalled();
    expect(incrementPointsMock).not.toHaveBeenCalled();
  });

  it("kaster HabitAlreadyCompletedError og giver ingen point, hvis loggen allerede findes", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    // Det unikke indeks (habitId + completedAt) giver duplicate key-fejl 11000
    habitLogModel.create.mockRejectedValue({ code: 11000 });

    await expect(habitService.completeHabit(userId, habitId)).rejects.toThrow(HabitAlreadyCompletedError);

    expect(incrementPointsMock).not.toHaveBeenCalled();
  });

  it("sender andre databasefejl videre uændret", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    const dbError = new Error("forbindelsen røg");
    habitLogModel.create.mockRejectedValue(dbError);

    await expect(habitService.completeHabit(userId, habitId)).rejects.toBe(dbError);

    expect(incrementPointsMock).not.toHaveBeenCalled();
  });
});

describe("completeHabit, hvis point ikke kan lægges til", () => {
  const habit = { _id: habitId, userId, name: "Løb en tur", weekdays: [0, 1, 2, 3, 4, 5, 6], difficulty: "let" };
  const logId = new Types.ObjectId();

  it("sletter loggen igen og sender fejlen videre, så brugeren kan prøve igen", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.create.mockResolvedValue({ _id: logId });
    const pointsError = new Error("Brugeren findes ikke");
    incrementPointsMock.mockRejectedValue(pointsError);

    await expect(habitService.completeHabit(userId, habitId)).rejects.toBe(pointsError);

    expect(habitLogModel.deleteOne).toHaveBeenCalledWith({ _id: logId });
    expect(habitLogModel.find).not.toHaveBeenCalled();
  });
});

describe("undoCompleteHabit", () => {
  const allDays = [0, 1, 2, 3, 4, 5, 6];
  const habit = { _id: habitId, userId, name: "Løb en tur", weekdays: allDays, difficulty: "middel" };
  const logDate = new Date(2026, 9, 16);
  const log = { _id: new Types.ObjectId(), habitId, completedAt: logDate, pointsAwarded: 20 };

  // find(...).select(...).lean() er en kæde, så mocken skal returnere objekter med select og lean
  function mockLogs(dates: Date[]) {
    const lean = jest.fn().mockResolvedValue(dates.map((completedAt) => ({ completedAt })));
    const select = jest.fn().mockReturnValue({ lean });
    habitLogModel.find.mockReturnValue({ select });
  }

  it("sletter dagens log og trækker de point tilbage, den gav", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndDelete.mockResolvedValue(log);
    decrementPointsMock.mockResolvedValue(50);
    mockLogs([]);

    const result = await habitService.undoCompleteHabit(userId, habitId);

    expect(habitLogModel.findOneAndDelete).toHaveBeenCalledWith({
      habitId,
      completedAt: new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()),
      isProtected: { $ne: true }, // et skjold er ikke en gennemførsel og må ikke fortrydes her
    });
    expect(decrementPointsMock).toHaveBeenCalledWith(userId, 20);
    expect(result).toEqual({ pointsRemoved: 20, streak: 0, totalPoints: 50 });
  });

  it("regner streaken ud igen uden dagens log", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndDelete.mockResolvedValue(log);
    decrementPointsMock.mockResolvedValue(30);
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    mockLogs([yesterday]);

    const result = await habitService.undoCompleteHabit(userId, habitId);

    expect(result.streak).toBe(1);
  });

  it("leder kun efter vanen blandt brugerens egne", async () => {
    habitModel.findOne.mockResolvedValue(null);

    await expect(habitService.undoCompleteHabit(userId, habitId)).rejects.toThrow(HabitNotFoundError);

    expect(habitModel.findOne).toHaveBeenCalledWith({ _id: habitId, userId });
    expect(habitLogModel.findOneAndDelete).not.toHaveBeenCalled();
    expect(decrementPointsMock).not.toHaveBeenCalled();
  });

  it("kaster HabitNotCompletedError og trækker ingen point, hvis vanen ikke er gennemført i dag", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndDelete.mockResolvedValue(null);

    await expect(habitService.undoCompleteHabit(userId, habitId)).rejects.toThrow(HabitNotCompletedError);

    expect(decrementPointsMock).not.toHaveBeenCalled();
  });

  it("lægger loggen tilbage og sender fejlen videre, hvis point ikke kan trækkes fra", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndDelete.mockResolvedValue(log);
    const pointsError = new Error("Brugeren findes ikke");
    decrementPointsMock.mockRejectedValue(pointsError);

    await expect(habitService.undoCompleteHabit(userId, habitId)).rejects.toBe(pointsError);

    expect(habitLogModel.create).toHaveBeenCalledWith({
      habitId,
      completedAt: logDate,
      pointsAwarded: 20,
    });
  });
});

describe("undoCompleteHabit, hvis pointene er brugt", () => {
  const habit = { _id: habitId, userId, name: "Løb en tur", weekdays: [0, 1, 2, 3, 4, 5, 6], difficulty: "middel" };
  const logDate = new Date(2026, 9, 16);
  const log = { _id: new Types.ObjectId(), habitId, completedAt: logDate, pointsAwarded: 20 };

  it("afviser fortrydelsen og lægger gennemførslen tilbage, så man ikke går i minus", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndDelete.mockResolvedValue(log);
    decrementPointsMock.mockRejectedValue(new PointsAlreadySpentError());

    await expect(habitService.undoCompleteHabit(userId, habitId)).rejects.toThrow(PointsAlreadySpentError);

    expect(habitLogModel.create).toHaveBeenCalledWith({ habitId, completedAt: logDate, pointsAwarded: 20 });
  });
});

describe("completeHabit, hvis vanen ikke er planlagt i dag", () => {
  // Alle ugedage undtagen i dag
  // FIXED_NOW bruges, fordi linjen kører, før beforeEach har frosset uret
  const notToday = [0, 1, 2, 3, 4, 5, 6].filter((day) => day !== FIXED_NOW.getDay());
  const habit = { _id: habitId, userId, name: "Løb en tur", weekdays: notToday, difficulty: "let" };

  it("kaster HabitNotScheduledError og opretter ingen log og giver ingen point", async () => {
    habitModel.findOne.mockResolvedValue(habit);

    await expect(habitService.completeHabit(userId, habitId)).rejects.toThrow(HabitNotScheduledError);

    expect(habitLogModel.create).not.toHaveBeenCalled();
    expect(incrementPointsMock).not.toHaveBeenCalled();
  });
});

describe("getOverview, skjold og beskyttelse", () => {
  const everyDay = [0, 1, 2, 3, 4, 5, 6];
  // FIXED_NOW er fredag 16. okt. 2026. Opdelt i dage for at være nem at læse.
  const day = (date: number) => new Date(2026, 9, date);

  function overviewFor(logs: unknown[], weekdays = everyDay) {
    mockFind([{ _id: habitId, userId, ...input, weekdays }]);
    mockLogFind(logs);
    return habitService.getOverview(userId).then((result) => result[0]);
  }

  it("tæller ikke et skjold med i streaken og lader det ikke bryde den", async () => {
    // Onsdag gennemført, torsdag beskyttet, i dag (fredag) endnu ikke gjort
    const habit = await overviewFor([
      { habitId, completedAt: day(14) },
      { habitId, completedAt: day(15), isProtected: true },
    ]);

    expect(habit).toMatchObject({ streak: 1, completedToday: false, protectedToday: false });
  });

  it("viser, at et skjold kan købes, og hvad det koster (3 gange dagens point)", async () => {
    const habit = await overviewFor([{ habitId, completedAt: day(15) }]);

    expect(habit.protection).toEqual({ available: true, cost: 60, reason: null });
  });

  it("kan ikke beskytte en vane uden streak", async () => {
    const habit = await overviewFor([]);

    expect(habit.protection).toEqual({ available: false, cost: 60, reason: "Ingen streak at beskytte" });
  });

  it("kan ikke beskytte en dag, der allerede er beskyttet, og viser protectedToday", async () => {
    const habit = await overviewFor([
      { habitId, completedAt: day(15) },
      { habitId, completedAt: day(16), isProtected: true },
    ]);

    expect(habit).toMatchObject({ protectedToday: true, completedToday: false });
    expect(habit.protection).toMatchObject({ available: false, reason: "Allerede beskyttet i dag" });
  });

  it("kan ikke beskytte en dag, der allerede er gennemført", async () => {
    const habit = await overviewFor([{ habitId, completedAt: day(16) }]);

    expect(habit).toMatchObject({ completedToday: true, protectedToday: false });
    expect(habit.protection).toMatchObject({ available: false, reason: "Allerede gennemført i dag" });
  });

  it("kan ikke beskytte en dag, vanen ikke er planlagt, og sender scheduledToday med", async () => {
    const notToday = everyDay.filter((d) => d !== FIXED_NOW.getDay());
    const habit = await overviewFor([{ habitId, completedAt: day(15) }], notToday);

    expect(habit.scheduledToday).toBe(false);
    expect(habit.protection).toMatchObject({ available: false, reason: "Ikke planlagt i dag" });
  });

  it("behandler gamle logs uden isProtected som gennemførte", async () => {
    const habit = await overviewFor([{ habitId, completedAt: day(16) }]);

    expect(habit.completedToday).toBe(true);
  });
});

describe("completeHabit på en beskyttet dag", () => {
  const habit = { _id: habitId, userId, name: "Løb en tur", weekdays: [0, 1, 2, 3, 4, 5, 6], difficulty: "middel" };
  const shield = { _id: new Types.ObjectId(), habitId, isProtected: true, pointsSpent: 60 };

  function mockLogs(dates: Date[]) {
    const lean = jest.fn().mockResolvedValue(dates.map((completedAt) => ({ completedAt })));
    habitLogModel.find.mockReturnValue({ select: jest.fn().mockReturnValue({ lean }) });
  }

  it("gør skjoldet til en gennemførsel i stedet for at oprette en ny log", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndUpdate.mockResolvedValue(shield);
    incrementPointsMock.mockResolvedValue(180);
    mockLogs([new Date(2026, 9, 16)]);

    await habitService.completeHabit(userId, habitId);

    expect(habitLogModel.findOneAndUpdate).toHaveBeenCalledWith(
      { habitId, completedAt: new Date(2026, 9, 16), isProtected: true },
      { isProtected: false, pointsAwarded: 20, pointsSpent: 0 },
      { returnDocument: "before" },
    );
    expect(habitLogModel.create).not.toHaveBeenCalled();
  });

  it("refunderer skjoldets pris oveni dagens point i ét kald", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndUpdate.mockResolvedValue(shield);
    incrementPointsMock.mockResolvedValue(180);
    mockLogs([new Date(2026, 9, 16)]);

    const result = await habitService.completeHabit(userId, habitId);

    expect(incrementPointsMock).toHaveBeenCalledTimes(1);
    expect(incrementPointsMock).toHaveBeenCalledWith(userId, 20 + 60);
    expect(result).toEqual({ pointsAwarded: 20, pointsRefunded: 60, streak: 1, totalPoints: 180 });
  });

  it("gør skjoldet tilbage til et skjold, hvis point ikke kan lægges til", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndUpdate.mockResolvedValue(shield);
    const pointsError = new Error("Brugeren findes ikke");
    incrementPointsMock.mockRejectedValue(pointsError);

    await expect(habitService.completeHabit(userId, habitId)).rejects.toBe(pointsError);

    expect(habitLogModel.updateOne).toHaveBeenCalledWith(
      { _id: shield._id },
      { isProtected: true, pointsAwarded: 0, pointsSpent: 60 },
    );
    expect(habitLogModel.deleteOne).not.toHaveBeenCalled();
  });

  it("opretter en almindelig log, når dagen ikke er beskyttet, og refunderer ingenting", async () => {
    habitModel.findOne.mockResolvedValue(habit);
    habitLogModel.findOneAndUpdate.mockResolvedValue(null);
    habitLogModel.create.mockResolvedValue({ _id: new Types.ObjectId() });
    incrementPointsMock.mockResolvedValue(120);
    mockLogs([new Date(2026, 9, 16)]);

    const result = await habitService.completeHabit(userId, habitId);

    expect(habitLogModel.create).toHaveBeenCalledTimes(1);
    expect(incrementPointsMock).toHaveBeenCalledWith(userId, 20);
    expect(result.pointsRefunded).toBe(0);
  });
});
