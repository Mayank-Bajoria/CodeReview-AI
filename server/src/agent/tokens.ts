import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../db/prisma.js";
import type { AuthenticatedUser } from "../middleware/requireAuth.js";

export type AgentTokenScope = "review" | "publish";

const ALLOWED_SCOPES = new Set<AgentTokenScope>(["review", "publish"]);
const LAST_USED_THROTTLE_MS = 5 * 60 * 1000;
const DEFAULT_EXPIRY_DAYS = 30;
const MAX_EXPIRY_DAYS = 365;

export class AgentTokenValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "AgentTokenValidationError";
  }
}

export class AgentTokenNotFoundError extends Error {
  readonly status = 404;
  constructor() {
    super("Agent token not found");
    this.name = "AgentTokenNotFoundError";
  }
}

export type StoredAgentTokenSummary = {
  id: string;
  name: string;
  prefix: string;
  scopes: AgentTokenScope[];
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type CreatedAgentTokenResult = {
  token: StoredAgentTokenSummary;
  rawToken: string;
};

export type VerifiedAgentAuth = {
  tokenId: string;
  scopes: AgentTokenScope[];
  user: AuthenticatedUser;
};

export type AgentTokenRecord = {
  id: string;
  userId: string;
  scopes: string[];
  expiresAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  user: AuthenticatedUser;
};

export type AgentTokenStore = {
  listByUser(userId: string): Promise<StoredAgentTokenSummary[]>;
  create(input: {
    userId: string;
    name: string;
    tokenHash: string;
    prefix: string;
    scopes: AgentTokenScope[];
    expiresAt: Date;
  }): Promise<StoredAgentTokenSummary>;
  revoke(userId: string, tokenId: string, now: Date): Promise<boolean>;
  findByHash(tokenHash: string): Promise<AgentTokenRecord | null>;
  touchLastUsed(tokenId: string, now: Date, cutoff: Date): Promise<void>;
};

export function hashAgentToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateAgentToken(): {
  rawToken: string;
  tokenHash: string;
  prefix: string;
} {
  const rawToken = `crai_${randomBytes(32).toString("base64url")}`;
  return {
    rawToken,
    tokenHash: hashAgentToken(rawToken),
    prefix: rawToken.slice(0, 12),
  };
}

function toSummary(record: {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  expiresAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}): StoredAgentTokenSummary {
  return {
    id: record.id,
    name: record.name,
    prefix: record.prefix,
    scopes: record.scopes.filter((s): s is AgentTokenScope =>
      ALLOWED_SCOPES.has(s as AgentTokenScope),
    ),
    expiresAt: record.expiresAt.toISOString(),
    lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
    revokedAt: record.revokedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
  };
}

export const prismaAgentTokenStore: AgentTokenStore = {
  async listByUser(userId) {
    const rows = await prisma.agentToken.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        prefix: true,
        scopes: true,
        expiresAt: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
    return rows.map(toSummary);
  },

  async create(input) {
    const row = await prisma.agentToken.create({
      data: input,
      select: {
        id: true,
        name: true,
        prefix: true,
        scopes: true,
        expiresAt: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
    return toSummary(row);
  },

  async revoke(userId, tokenId, now) {
    const updated = await prisma.agentToken.updateMany({
      where: { id: tokenId, userId, revokedAt: null },
      data: { revokedAt: now },
    });
    if (updated.count > 0) {
      return true;
    }
    const exists = await prisma.agentToken.findFirst({
      where: { id: tokenId, userId },
      select: { id: true },
    });
    return exists !== null;
  },

  async findByHash(tokenHash) {
    return prisma.agentToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        scopes: true,
        expiresAt: true,
        lastUsedAt: true,
        revokedAt: true,
        user: {
          select: {
            id: true,
            login: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });
  },

  async touchLastUsed(tokenId, now, cutoff) {
    await prisma.agentToken.updateMany({
      where: {
        id: tokenId,
        OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: cutoff } }],
      },
      data: { lastUsedAt: now },
    });
  },
};

export function validateCreateTokenInput(body: unknown): {
  name: string;
  scopes: AgentTokenScope[];
  expiresInDays: number;
} {
  if (typeof body !== "object" || body === null) {
    throw new AgentTokenValidationError("Request body must be a JSON object");
  }
  const record = body as Record<string, unknown>;

  if (typeof record.name !== "string") {
    throw new AgentTokenValidationError("Token name is required");
  }
  const name = record.name.trim();
  if (name.length === 0 || name.length > 80) {
    throw new AgentTokenValidationError(
      "Token name must be 1 to 80 characters",
    );
  }

  let scopes: AgentTokenScope[] = ["review"];
  if ("scopes" in record) {
    if (!Array.isArray(record.scopes) || record.scopes.length === 0) {
      throw new AgentTokenValidationError(
        "At least one token scope is required",
      );
    }
    const parsed = new Set<AgentTokenScope>();
    for (const item of record.scopes) {
      if (
        typeof item !== "string" ||
        !ALLOWED_SCOPES.has(item as AgentTokenScope)
      ) {
        throw new AgentTokenValidationError(
          "Token scopes must be review or publish",
        );
      }
      parsed.add(item as AgentTokenScope);
    }
    scopes = Array.from(parsed);
  }

  let expiresInDays = DEFAULT_EXPIRY_DAYS;
  if ("expiresInDays" in record && record.expiresInDays !== undefined) {
    if (
      typeof record.expiresInDays !== "number" ||
      !Number.isSafeInteger(record.expiresInDays) ||
      record.expiresInDays < 1 ||
      record.expiresInDays > MAX_EXPIRY_DAYS
    ) {
      throw new AgentTokenValidationError(
        `expiresInDays must be an integer from 1 to ${MAX_EXPIRY_DAYS}`,
      );
    }
    expiresInDays = record.expiresInDays;
  }

  return { name, scopes, expiresInDays };
}

export async function listAgentTokensForUser(
  userId: string,
  store: AgentTokenStore = prismaAgentTokenStore,
): Promise<StoredAgentTokenSummary[]> {
  return store.listByUser(userId);
}

export async function createAgentTokenForUser(
  userId: string,
  body: unknown,
  store: AgentTokenStore = prismaAgentTokenStore,
  now: Date = new Date(),
): Promise<CreatedAgentTokenResult> {
  const input = validateCreateTokenInput(body);
  const { rawToken, tokenHash, prefix } = generateAgentToken();
  const expiresAt = new Date(
    now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000,
  );

  const token = await store.create({
    userId,
    name: input.name,
    tokenHash,
    prefix,
    scopes: input.scopes,
    expiresAt,
  });

  return { token, rawToken };
}

export async function revokeAgentTokenForUser(
  userId: string,
  tokenId: string,
  store: AgentTokenStore = prismaAgentTokenStore,
  now: Date = new Date(),
): Promise<void> {
  const found = await store.revoke(userId, tokenId, now);
  if (!found) {
    throw new AgentTokenNotFoundError();
  }
}

export async function authenticateAgentToken(
  rawToken: string,
  store: AgentTokenStore = prismaAgentTokenStore,
  now: Date = new Date(),
): Promise<VerifiedAgentAuth | null> {
  if (!rawToken.startsWith("crai_") || rawToken.length < 20) {
    return null;
  }

  const record = await store.findByHash(hashAgentToken(rawToken));
  if (!record || record.revokedAt !== null || record.expiresAt <= now) {
    return null;
  }

  const cutoff = new Date(now.getTime() - LAST_USED_THROTTLE_MS);
  if (record.lastUsedAt === null || record.lastUsedAt < cutoff) {
    void store.touchLastUsed(record.id, now, cutoff).catch(() => {
      console.error("Failed to update agent token lastUsedAt");
    });
  }

  return {
    tokenId: record.id,
    scopes: record.scopes.filter((s): s is AgentTokenScope =>
      ALLOWED_SCOPES.has(s as AgentTokenScope),
    ),
    user: record.user,
  };
}

export function isAgentTokenId(id: string): boolean {
  return /^c[a-z0-9]{8,32}$/.test(id);
}
