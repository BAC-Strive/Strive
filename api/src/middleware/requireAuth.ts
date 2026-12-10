import type { NextFunction, Request, Response } from "express";
import { verifyToken } from "../lib/jwt";
import { UnauthorizedError } from "../errors/authErrors";

// Beskytter en route, så kun brugere med en gyldig token kan tilgå den.
// Brug: router.get("/habits", requireAuth, handler) - så vil handler kun blive kaldt, hvis brugeren har en gyldig token.
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
	// Appen sender tokenen som: Authorization: Bearer <token>
	const header = req.headers.authorization;
	if (!header?.startsWith("Bearer ")) {
		return next(new UnauthorizedError());
	}

	try {
		// Sætter req.userId, så routes kan se, hvem der spørger
		req.userId = verifyToken(header.slice("Bearer ".length));
		next();
	} catch {
		// Tokenen er forfalsket eller udløbet
		next(new UnauthorizedError());
	}
}