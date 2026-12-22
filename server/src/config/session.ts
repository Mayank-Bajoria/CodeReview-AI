import { env } from "./env.js";

export const SESSION_COOKIE_NAME = "sid";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: env.isProduction ? ("none" as const) : ("lax" as const),
    secure: env.isProduction,
    maxAge: SESSION_TTL_MS,
    path: "/",
  };
}
