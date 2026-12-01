import type { NextFunction, Request, Response } from "express";
import type { Dependencias } from "../dependencias";

/**
 * Reads the authenticated user through the injected authenticator (Clerk in
 * production). Keeping the authorization boundary in one middleware makes it
 * impossible to accidentally expose CRM data when adding a route.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const request = req as Request & { userId?: string };
  const deps = req.app.locals["dependencias"] as Dependencias;
  const userId = deps.autenticar(req) ?? request.userId;

  if (!userId) {
    res.status(401).json({ error: "Autenticação necessária" });
    return;
  }

  request.userId = userId;
  next();
}
