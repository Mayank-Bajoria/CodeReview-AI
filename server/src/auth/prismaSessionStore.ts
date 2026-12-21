import session from "express-session";
import type { SessionData } from "express-session";
import { prisma } from "../db/prisma.js";
import { SESSION_TTL_MS } from "../config/session.js";

type StoreCallback = (err?: unknown, session?: SessionData | null) => void;

function serializeSession(value: SessionData): string {
  const record = value as SessionData & { req?: unknown };
  const { req: _request, ...data } = record;
  return JSON.stringify(data);
}

function userIdFrom(data: string): string | null {
  const parsed: unknown = JSON.parse(data);

  if (typeof parsed !== "object" || parsed === null || !("userId" in parsed)) {
    return null;
  }

  const userId = parsed.userId;
  return typeof userId === "string" && userId !== "" ? userId : null;
}

function expiresAtFrom(value: SessionData): Date {
  const expires = value.cookie.expires;

  if (expires instanceof Date && !Number.isNaN(expires.getTime())) {
    return expires;
  }

  if (typeof expires === "string") {
    const parsed = new Date(expires);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  return new Date(Date.now() + SESSION_TTL_MS);
}

export class PrismaSessionStore extends session.Store {
  get(sid: string, callback: StoreCallback): void {
    prisma.session
      .findUnique({ where: { id: sid } })
      .then(async (row) => {
        if (!row) {
          callback(undefined, null);
          return;
        }

        if (row.expiresAt.getTime() <= Date.now()) {
          await prisma.session.deleteMany({ where: { id: sid } });
          callback(undefined, null);
          return;
        }

        callback(undefined, JSON.parse(row.data) as SessionData);
      })
      .catch((error: unknown) => {
        callback(error);
      });
  }

  set(sid: string, sess: SessionData, callback?: (err?: unknown) => void): void {
    const done = callback ?? (() => undefined);

    try {
      const data = serializeSession(sess);
      const userId = userIdFrom(data);
      const expiresAt = expiresAtFrom(sess);

      prisma.session
        .upsert({
          where: { id: sid },
          create: { id: sid, userId, data, expiresAt },
          update: { userId, data, expiresAt },
        })
        .then(() => {
          done();
        })
        .catch((error: unknown) => {
          done(error);
        });
    } catch (error) {
      done(error);
    }
  }

  destroy(sid: string, callback?: (err?: unknown) => void): void {
    const done = callback ?? (() => undefined);

    prisma.session
      .deleteMany({ where: { id: sid } })
      .then(() => {
        done();
      })
      .catch((error: unknown) => {
        done(error);
      });
  }

  touch(sid: string, sess: SessionData, callback?: () => void): void {
    const done = callback ?? (() => undefined);

    prisma.session
      .updateMany({
        where: { id: sid },
        data: { expiresAt: expiresAtFrom(sess) },
      })
      .then(() => {
        done();
      })
      .catch(() => {
        done();
      });
  }
}

export function deleteExpiredSessions(): Promise<number> {
  return prisma.session
    .deleteMany({
      where: { expiresAt: { lt: new Date() } },
    })
    .then((result) => result.count);
}
