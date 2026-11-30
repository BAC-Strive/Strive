import { AppError } from "./appError";

// Vanen findes ikke, eller den tilhører en anden bruger
export class HabitNotFoundError extends AppError {
    constructor() {
        super(404, "Vanen findes ikke");
    }
}

// Vanen har allerede en gennemførsel for i dag
export class HabitAlreadyCompletedError extends AppError {
    constructor() {
        super(409, "Vanen er allerede gennemført i dag");
    }
}

// Der er ingen gennemførsel for i dag at fortryde
export class HabitNotCompletedError extends AppError {
    constructor() {
        super(409, "Vanen er ikke gennemført i dag");
    }
}

// Vanen er ikke planlagt til den ugedag, den forsøges gennemført på
export class HabitNotScheduledError extends AppError {
    constructor() {
        super(400, "Vanen skal ikke gennemføres i dag");
    }
}

// Der registreres fremgang på en vane uden mål
export class HabitHasNoGoalError extends AppError {
    constructor() {
        super(400, "Vanen har ikke et mål");
    }
}

// En vane med trin tæller i hele trin, så 0,5 trin giver ikke mening
export class InvalidStepAmountError extends AppError {
    constructor() {
        super(400, "Trin skal registreres som hele tal");
    }
}

// Dagen er allerede beskyttet med et skjold
export class HabitAlreadyProtectedError extends AppError {
    constructor() {
        super(409, "Vanen er allerede beskyttet i dag");
    }
}

// Der er ingen streak at beskytte (vanen er ny, eller streaken er brudt)
export class NoStreakToProtectError extends AppError {
    constructor() {
        super(409, "Der er ingen streak at beskytte");
    }
}

// Der er intet skjold for i dag at fortryde
export class HabitNotProtectedError extends AppError {
    constructor() {
        super(409, "Vanen er ikke beskyttet i dag");
    }
}

// To kald kom samtidigt, og dagen er blevet gennemført eller beskyttet, siden vi tjekkede
export class HabitDayTakenError extends AppError {
    constructor() {
        super(409, "Vanen er allerede gennemført eller beskyttet i dag");
    }
}
