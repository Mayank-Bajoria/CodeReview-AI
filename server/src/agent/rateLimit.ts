import type { RequestHandler } from "express";
import { prisma } from "../db/prisma.js";

/**
 * Fixed-window PostgreSQL-backed rate limiter for agent endpoints.
 *
 * Uses an atomic INSERT ... ON CONFLICT DO UPDATE increment so limits are
 * enforced consistently across multiple Render instances without Redis.
 *
 * Limitation: Fixed-window counting permits a boundary burst of up to 2x
 * `maxRequests` across adjacent minute boundaries (e.g., 60 requests at :59s
 * followed by 60 requests at :01s).
 */
export const AGENT_RATE_LIMIT_WINDOW_MS = 60_000;
export const AGENT_RATE_LIMIT_MAX_REQUESTS = 60;
const CLEANUP_RETENTION_MS = 10 * 60_000;

export type RateLimitStore = {
  incrementWindow(tokenId: string, windowStart: Date): Promise<number>;
  cleanupExpired(cutoff: Date): Promise<void>;
};

export const prismaRateLimitStore: RateLimitStore = {
  async incrementWindow(tokenId, windowStart) {
    const rows = await prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "AgentRateLimit" ("tokenId", "windowStart", "count")
      VALUES (${tokenId}, ${windowStart}, 1)
      ON CONFLICT ("tokenId", "windowStart")
      DO UPDATE SET "count" = "AgentRateLimit"."count" + 1
      RETURNING "count"
    `;
    return Number(rows[0]?.count ?? 1);
  },

  async cleanupExpired(cutoff) {
    await prisma.agentRateLimit.deleteMany({
      where: { windowStart: { lt: cutoff } },
    });
  },
};

export type RateLimitCheckResult =
  | { allowed: true; remaining: number; limit: number }
  | { allowed: false; retryAfterSeconds: number; limit: number };

export async function checkAgentRateLimit(
  tokenId: string,
  options: {
    store?: RateLimitStore;
    nowMs?: number;
    windowMs?: number;
    maxRequests?: number;
  } = {},
): Promise<RateLimitCheckResult> {
  const store = options.store ?? prismaRateLimitStore;
  const nowMs = options.nowMs ?? Date.now();
  const windowMs = options.windowMs ?? AGENT_RATE_LIMIT_WINDOW_MS;
  const maxRequests = options.maxRequests ?? AGENT_RATE_LIMIT_MAX_REQUESTS;

  const windowStartMs = Math.floor(nowMs / windowMs) * windowMs;
  const windowStart = new Date(windowStartMs);

  const count = await store.incrementWindow(tokenId, windowStart);

  // Periodically prune expired windows (~2% of requests) without blocking.
  if (Math.random() < 0.02) {
    const cutoff = new Date(windowStartMs - CLEANUP_RETENTION_MS);
    void store.cleanupExpired(cutoff).catch(() => {
      console.error("Failed to clean up expired agent rate-limit windows");
    });
  }

  if (count > maxRequests) {
    const windowEndMs = windowStartMs + windowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((windowEndMs - nowMs) / 1000),
    );
    return { allowed: false, retryAfterSeconds, limit: maxRequests };
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - count),
    limit: maxRequests,
  };
}

export function createAgentRateLimitMiddleware(options?: {
  store?: RateLimitStore;
  windowMs?: number;
  maxRequests?: number;
}): RequestHandler {
  return async (req, res, next) => {
    const tokenId = res.locals.agentToken?.tokenId;
    if (!tokenId) {
      res.status(401).json({
        error: { message: "Agent authentication required", status: 401 },
      });
      return;
    }

    try {
      const result = await checkAgentRateLimit(tokenId, options);
      res.setHeader("X-RateLimit-Limit", String(result.limit));

      if (!result.allowed) {
        res.setHeader("Retry-After", String(result.retryAfterSeconds));
        res.status(429).json({
          error: {
            message: "Rate limit exceeded. Try again later.",
            status: 429,
          },
        });
        return;
      }

      res.setHeader("X-RateLimit-Remaining", String(result.remaining));
      next();
    } catch {
      console.error("Agent rate limit check failed");
      res.status(503).json({
        error: { message: "Rate limit service unavailable", status: 503 },
      });
    }
  };
}

export const agentRateLimit = createAgentRateLimitMiddleware();
