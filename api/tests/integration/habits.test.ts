import request from "supertest";
import { Error as MongooseError, Types } from "mongoose";
import app from "../../src/app";
import * as habitService from "../../src/services/habitService";
import * as rewardService from "../../src/services/rewardService";
import { signToken } from "../../src/lib/jwt";
import {
  HabitNotFoundError,
  HabitAlreadyCompletedError,
  HabitNotCompletedError,
  HabitNotScheduledError,
  HabitAlreadyProtectedError,
  HabitNotProtectedError,
  HabitDayTakenError,
  NoStreakToProtectError,
  HabitHasNoGoalError,
} from "../../src/errors/habitErrors";
import { NotEnoughPointsError, PointsAlreadySpentError } from "../../src/errors/pointsErrors";

// Servicen mockes, så testene kun handler om HTTP-laget: auth, validering og statuskoder
jest.mock("../../src/services/habitService");
jest.mock("../../src/services/rewardService");
const service = habitService as jest.Mocked<typeof habitService>;
const rewards = rewardService as jest.Mocked<typeof rewardService>;

const userId = new Types.ObjectId().toString();
const habitId = new Types.ObjectId().toString();
// Rigtig token underskrevet med test-hemmeligheden fra setupEnv.ts
const auth = { Authorization: `Bearer ${signToken(userId)}` };
const validHabit = { name: "Løb en tur", weekdays: [1, 3], difficulty: "middel" };

beforeEach(() => {
  jest.resetAllMocks();
});

describe("auth på /habits", () => {
  it("svarer 401 uden token", async () => {
    const res = await request(app).get("/habits");

    expect(res.status).toBe(401);
    expect(service.getOverview).not.toHaveBeenCalled();
  });

  it("svarer 401 med ugyldig token", async () => {
    const res = await request(app).get("/habits").set("Authorization", "Bearer ugyldig");

    expect(res.status).toBe(401);
  });
});

describe("GET /habits", () => {
  it("svarer 200 med brugerens vaner", async () => {
    const habits = [{ _id: habitId, userId, ...validHabit }];
    service.getOverview.mockResolvedValue(habits as never);

    const res = await request(app).get("/habits").set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(habits);
    // userId kommer fra tokenen, ikke fra klienten
    expect(service.getOverview).toHaveBeenCalledWith(userId);
  });
});

describe("POST /habits", () => {
  it("svarer 201 med den oprettede vane (US6)", async () => {
    const saved = { _id: habitId, userId, ...validHabit };
    service.createHabit.mockResolvedValue(saved as never);

    const res = await request(app).post("/habits").set(auth).send(validHabit);

    expect(res.status).toBe(201);
    expect(res.body).toEqual(saved);
    expect(service.createHabit).toHaveBeenCalledWith(userId, validHabit);
  });

  it("sender det rensede input videre til servicen", async () => {
    service.createHabit.mockResolvedValue({} as never);

    await request(app)
      .post("/habits")
      .set(auth)
      .send({ ...validHabit, name: "  Løb en tur  ", weekdays: [3, 1, 1] });

    expect(service.createHabit).toHaveBeenCalledWith(userId, validHabit);
  });

  it("svarer 400 og opretter intet ved ugyldigt input", async () => {
    const res = await request(app).post("/habits").set(auth).send({ ...validHabit, weekdays: [] });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Vælg mindst én dag" });
    expect(service.createHabit).not.toHaveBeenCalled();
  });

  it("gemmer et mål med mængde og enhed", async () => {
    service.createHabit.mockResolvedValue({} as never);
    const goal = { mode: "amount", target: 2, unit: "liter" };

    const res = await request(app).post("/habits").set(auth).send({ ...validHabit, goal });

    expect(res.status).toBe(201);
    expect(service.createHabit).toHaveBeenCalledWith(userId, { ...validHabit, goal });
  });

  it("svarer 400, hvis et mål med mængde mangler en enhed", async () => {
    const goal = { mode: "amount", target: 2, unit: " " };

    const res = await request(app).post("/habits").set(auth).send({ ...validHabit, goal });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Enhed skal udfyldes" });
    expect(service.createHabit).not.toHaveBeenCalled();
  });

  it("svarer 400, hvis antal trin ikke er et helt tal", async () => {
    const goal = { mode: "steps", target: 2.5 };

    const res = await request(app).post("/habits").set(auth).send({ ...validHabit, goal });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Antal trin skal være et helt tal" });
  });

  it("svarer 400 ved en ukendt type mål", async () => {
    const goal = { mode: "tid", target: 30 };

    const res = await request(app).post("/habits").set(auth).send({ ...validHabit, goal });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Målet skal være mængde eller trin" });
  });

  it("svarer 400 ved ugyldig JSON", async () => {
    const res = await request(app)
      .post("/habits")
      .set(auth)
      .set("Content-Type", "application/json")
      .send('{"name":');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Ugyldig JSON" });
  });
});

describe("PATCH /habits/:id", () => {
  it("svarer 200 med den opdaterede vane (US7)", async () => {
    const updated = { _id: habitId, userId, ...validHabit, name: "Nyt navn" };
    service.updateHabit.mockResolvedValue(updated as never);

    const res = await request(app).patch(`/habits/${habitId}`).set(auth).send({ name: "Nyt navn" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(updated);
    expect(service.updateHabit).toHaveBeenCalledWith(userId, habitId, { name: "Nyt navn" });
  });

  it("sender kun det rensede input videre, så userId ikke kan ændres", async () => {
    service.updateHabit.mockResolvedValue({} as never);
    const otherUser = new Types.ObjectId().toString();

    await request(app)
      .patch(`/habits/${habitId}`)
      .set(auth)
      .send({ name: "  Nyt navn  ", weekdays: [5, 1, 1], userId: otherUser });

    expect(service.updateHabit).toHaveBeenCalledWith(userId, habitId, {
      name: "Nyt navn",
      weekdays: [1, 5],
    });
  });

  it("svarer 400 og ændrer intet ved tomt navn (samme validering som ved oprettelse)", async () => {
    const res = await request(app).patch(`/habits/${habitId}`).set(auth).send({ name: "   " });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Navn skal udfyldes" });
    expect(service.updateHabit).not.toHaveBeenCalled();
  });

  it("svarer 400, hvis der ikke er nogen felter at ændre", async () => {
    const res = await request(app).patch(`/habits/${habitId}`).set(auth).send({});

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Angiv mindst ét felt, der skal ændres" });
    expect(service.updateHabit).not.toHaveBeenCalled();
  });

  it("svarer 404, hvis vanen ikke findes eller tilhører en anden", async () => {
    service.updateHabit.mockRejectedValue(new HabitNotFoundError());

    const res = await request(app).patch(`/habits/${habitId}`).set(auth).send({ name: "Nyt navn" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Vanen findes ikke" });
  });

  it("svarer 401 uden token", async () => {
    const res = await request(app).patch(`/habits/${habitId}`).send({ name: "Nyt navn" });

    expect(res.status).toBe(401);
    expect(service.updateHabit).not.toHaveBeenCalled();
  });

  it("sender goal: null videre, så målet kan fjernes", async () => {
    service.updateHabit.mockResolvedValue({} as never);

    const res = await request(app).patch(`/habits/${habitId}`).set(auth).send({ goal: null });

    expect(res.status).toBe(200);
    expect(service.updateHabit).toHaveBeenCalledWith(userId, habitId, { goal: null });
  });
});

describe("POST /habits/:id/progress", () => {
  it("svarer 200 med fremgang, status, streak og point", async () => {
    const result = { progress: 2, completedToday: true, streak: 3, totalPoints: 70 };
    service.addProgress.mockResolvedValue(result);

    const res = await request(app).post(`/habits/${habitId}/progress`).set(auth).send({ amount: 0.5 });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(result);
    expect(service.addProgress).toHaveBeenCalledWith(userId, habitId, 0.5);
  });

  it("tillader et negativt tal, så man kan rette et fejltryk", async () => {
    service.addProgress.mockResolvedValue({ progress: 1, completedToday: false, streak: 0, totalPoints: null });

    const res = await request(app).post(`/habits/${habitId}/progress`).set(auth).send({ amount: -1 });

    expect(res.status).toBe(200);
    expect(service.addProgress).toHaveBeenCalledWith(userId, habitId, -1);
  });

  it("svarer 400 og registrerer intet, hvis mængden er 0", async () => {
    const res = await request(app).post(`/habits/${habitId}/progress`).set(auth).send({ amount: 0 });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Mængden må ikke være 0" });
    expect(service.addProgress).not.toHaveBeenCalled();
  });

  it("svarer 400, hvis mængden ikke er et tal", async () => {
    const res = await request(app).post(`/habits/${habitId}/progress`).set(auth).send({ amount: "0,5" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Mængden skal være et tal" });
  });

  it("svarer 400, hvis vanen ikke har et mål", async () => {
    service.addProgress.mockRejectedValue(new HabitHasNoGoalError());

    const res = await request(app).post(`/habits/${habitId}/progress`).set(auth).send({ amount: 1 });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Vanen har ikke et mål" });
  });

  it("svarer 404, hvis vanen ikke findes eller tilhører en anden", async () => {
    service.addProgress.mockRejectedValue(new HabitNotFoundError());

    const res = await request(app).post(`/habits/${habitId}/progress`).set(auth).send({ amount: 1 });

    expect(res.status).toBe(404);
  });

  it("svarer 409, hvis man trækker fra, og pointene allerede er brugt", async () => {
    service.addProgress.mockRejectedValue(new PointsAlreadySpentError());

    const res = await request(app).post(`/habits/${habitId}/progress`).set(auth).send({ amount: -1 });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Du har ikke point nok til at fortryde gennemførslen" });
  });

  it("svarer 401 uden token", async () => {
    const res = await request(app).post(`/habits/${habitId}/progress`).send({ amount: 1 });

    expect(res.status).toBe(401);
    expect(service.addProgress).not.toHaveBeenCalled();
  });
});

describe("DELETE /habits/:id", () => {
  it("svarer 204 uden indhold (US9)", async () => {
    service.deleteHabit.mockResolvedValue();

    const res = await request(app).delete(`/habits/${habitId}`).set(auth);

    expect(res.status).toBe(204);
    expect(res.body).toEqual({});
    expect(service.deleteHabit).toHaveBeenCalledWith(userId, habitId);
  });

  it("svarer 404, hvis vanen ikke findes eller tilhører en anden", async () => {
    service.deleteHabit.mockRejectedValue(new HabitNotFoundError());

    const res = await request(app).delete(`/habits/${habitId}`).set(auth);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Vanen findes ikke" });
  });

  it("svarer 400 ved ugyldigt id", async () => {
    // Det er den fejl, Mongoose kaster, når "abc" ikke kan laves om til et ObjectId
    service.deleteHabit.mockRejectedValue(new MongooseError.CastError("ObjectId", "abc", "_id"));

    const res = await request(app).delete("/habits/abc").set(auth);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Ugyldigt id" });
  });
});

describe("POST /habits/:id/complete", () => {
  it("svarer 201 med pointsAwarded, pointsRefunded, streak og totalPoints", async () => {
    const result = { pointsAwarded: 20, pointsRefunded: 0, streak: 3, totalPoints: 70 };
    service.completeHabit.mockResolvedValue(result);

    const res = await request(app).post(`/habits/${habitId}/complete`).set(auth);

    expect(res.status).toBe(201);
    expect(res.body).toEqual(result);
    // userId kommer fra tokenen, ikke fra klienten
    expect(service.completeHabit).toHaveBeenCalledWith(userId, habitId);
  });

  it("svarer 404, hvis vanen ikke findes eller tilhører en anden", async () => {
    service.completeHabit.mockRejectedValue(new HabitNotFoundError());

    const res = await request(app).post(`/habits/${habitId}/complete`).set(auth);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Vanen findes ikke" });
  });

  it("svarer 409, hvis vanen allerede er gennemført i dag", async () => {
    service.completeHabit.mockRejectedValue(new HabitAlreadyCompletedError());

    const res = await request(app).post(`/habits/${habitId}/complete`).set(auth);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Vanen er allerede gennemført i dag" });
  });

  it("svarer 401 uden token", async () => {
    const res = await request(app).post(`/habits/${habitId}/complete`);

    expect(res.status).toBe(401);
    expect(service.completeHabit).not.toHaveBeenCalled();
  });
});

describe("POST /habits/:id/complete, ugyldigt id", () => {
  it("svarer 400 ved ugyldigt id", async () => {
    // Det er den fejl, Mongoose kaster, når "abc" ikke kan laves om til et ObjectId
    service.completeHabit.mockRejectedValue(new MongooseError.CastError("ObjectId", "abc", "_id"));

    const res = await request(app).post("/habits/abc/complete").set(auth);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Ugyldigt id" });
  });
});

describe("DELETE /habits/:id/complete", () => {
  it("svarer 200 med pointsRemoved, streak og totalPoints (US8)", async () => {
    const result = { pointsRemoved: 20, streak: 2, totalPoints: 50 };
    service.undoCompleteHabit.mockResolvedValue(result);

    const res = await request(app).delete(`/habits/${habitId}/complete`).set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(result);
    expect(service.undoCompleteHabit).toHaveBeenCalledWith(userId, habitId);
  });

  it("svarer 404, hvis vanen ikke findes eller tilhører en anden", async () => {
    service.undoCompleteHabit.mockRejectedValue(new HabitNotFoundError());

    const res = await request(app).delete(`/habits/${habitId}/complete`).set(auth);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Vanen findes ikke" });
  });

  it("svarer 409, hvis vanen ikke er gennemført i dag", async () => {
    service.undoCompleteHabit.mockRejectedValue(new HabitNotCompletedError());

    const res = await request(app).delete(`/habits/${habitId}/complete`).set(auth);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Vanen er ikke gennemført i dag" });
  });

  it("svarer 401 uden token", async () => {
    const res = await request(app).delete(`/habits/${habitId}/complete`);

    expect(res.status).toBe(401);
    expect(service.undoCompleteHabit).not.toHaveBeenCalled();
  });
});

describe("POST /habits/:id/complete, ikke planlagt i dag", () => {
  it("svarer 400, hvis vanen ikke skal gennemføres i dag", async () => {
    service.completeHabit.mockRejectedValue(new HabitNotScheduledError());

    const res = await request(app).post(`/habits/${habitId}/complete`).set(auth);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Vanen skal ikke gennemføres i dag" });
  });
});

describe("POST /habits/:id/protect", () => {
  it("svarer 201 med pointsSpent og totalPoints", async () => {
    const result = { pointsSpent: 60, totalPoints: 40 };
    rewards.protectStreak.mockResolvedValue(result);

    const res = await request(app).post(`/habits/${habitId}/protect`).set(auth);

    expect(res.status).toBe(201);
    expect(res.body).toEqual(result);
    // userId kommer fra tokenen, ikke fra klienten
    expect(rewards.protectStreak).toHaveBeenCalledWith(userId, habitId);
  });

  it.each([
    ["404", new HabitNotFoundError(), 404, "Vanen findes ikke"],
    ["400 hvis vanen ikke er planlagt i dag", new HabitNotScheduledError(), 400, "Vanen skal ikke gennemføres i dag"],
    ["409 hvis dagen allerede er gennemført", new HabitAlreadyCompletedError(), 409, "Vanen er allerede gennemført i dag"],
    ["409 hvis dagen allerede er beskyttet", new HabitAlreadyProtectedError(), 409, "Vanen er allerede beskyttet i dag"],
    ["409 hvis der ingen streak er", new NoStreakToProtectError(), 409, "Der er ingen streak at beskytte"],
    ["409 hvis der ikke er point nok", new NotEnoughPointsError(), 409, "Du har ikke nok point"],
    [
      "409 hvis dagen blev gennemført eller beskyttet samtidig",
      new HabitDayTakenError(),
      409,
      "Vanen er allerede gennemført eller beskyttet i dag",
    ],
  ])("svarer %s", async (_navn, error, status, message) => {
    rewards.protectStreak.mockRejectedValue(error);

    const res = await request(app).post(`/habits/${habitId}/protect`).set(auth);

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ message });
  });

  it("svarer 400 ved ugyldigt id", async () => {
    rewards.protectStreak.mockRejectedValue(new MongooseError.CastError("ObjectId", "abc", "_id"));

    const res = await request(app).post("/habits/abc/protect").set(auth);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Ugyldigt id" });
  });

  it("svarer 401 uden token", async () => {
    const res = await request(app).post(`/habits/${habitId}/protect`);

    expect(res.status).toBe(401);
    expect(rewards.protectStreak).not.toHaveBeenCalled();
  });
});

describe("DELETE /habits/:id/protect", () => {
  it("svarer 200 med pointsRefunded og totalPoints", async () => {
    const result = { pointsRefunded: 60, totalPoints: 100 };
    rewards.unprotectStreak.mockResolvedValue(result);

    const res = await request(app).delete(`/habits/${habitId}/protect`).set(auth);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(result);
    expect(rewards.unprotectStreak).toHaveBeenCalledWith(userId, habitId);
  });

  it("svarer 404, hvis vanen ikke findes eller tilhører en anden", async () => {
    rewards.unprotectStreak.mockRejectedValue(new HabitNotFoundError());

    const res = await request(app).delete(`/habits/${habitId}/protect`).set(auth);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ message: "Vanen findes ikke" });
  });

  it("svarer 409, hvis vanen ikke er beskyttet i dag", async () => {
    rewards.unprotectStreak.mockRejectedValue(new HabitNotProtectedError());

    const res = await request(app).delete(`/habits/${habitId}/protect`).set(auth);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Vanen er ikke beskyttet i dag" });
  });

  it("svarer 401 uden token", async () => {
    const res = await request(app).delete(`/habits/${habitId}/protect`);

    expect(res.status).toBe(401);
    expect(rewards.unprotectStreak).not.toHaveBeenCalled();
  });
});

describe("DELETE /habits/:id/complete, pointene er brugt", () => {
  it("svarer 409, hvis brugeren ikke har point nok til at fortryde gennemførslen", async () => {
    service.undoCompleteHabit.mockRejectedValue(new PointsAlreadySpentError());

    const res = await request(app).delete(`/habits/${habitId}/complete`).set(auth);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ message: "Du har ikke point nok til at fortryde gennemførslen" });
  });
});
