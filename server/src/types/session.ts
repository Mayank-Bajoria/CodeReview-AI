import "express-session";
import type { AuthenticatedUser } from "../middleware/requireAuth.js";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    oauthState?: string;
  }
}

declare global {
  namespace Express {
    interface Locals {
      user?: AuthenticatedUser;
    }
  }
}
