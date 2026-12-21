import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import type { AuthenticatedUser } from "../middleware/requireAuth.js";
import type { FindingSeverity } from "../review/types.js";

const SEVERITIES = new Set<FindingSeverity>([
  "INFO",
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
]);

export type ReviewPreferences = {
  autoReviewOnWebhook: boolean;
  minSeverity: FindingSeverity;
  includeCustomRules: boolean;
};

export const DEFAULT_REVIEW_PREFERENCES: ReviewPreferences = {
  autoReviewOnWebhook: true,
  minSeverity: "INFO",
  includeCustomRules: true,
};

export type GithubConnectionStatus = {
  connected: boolean;
  login: string;
  scope: string | null;
  connectedRepositories: number;
  updatedAt: string | null;
};

export type AiProviderSummary = {
  provider: "local" | "gemini" | "mock";
  model: string | null;
  statusLabel: string;
  description: string;
};

export type SettingsResponse = {
  account: AuthenticatedUser;
  githubConnection: GithubConnectionStatus;
  preferences: ReviewPreferences;
  aiProvider: AiProviderSummary;
};

export class SettingsValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "SettingsValidationError";
  }
}

export type SettingsStore = {
  loadUserSettingsData(userId: string): Promise<{
    credential: { scope: string; updatedAt: Date } | null;
    connectedRepositories: number;
    preference: ReviewPreferences | null;
  }>;
  upsertPreferences(
    userId: string,
    update: Partial<ReviewPreferences>,
  ): Promise<ReviewPreferences>;
};

export const prismaSettingsStore: SettingsStore = {
  async loadUserSettingsData(userId) {
    const [credential, connectedRepositories, preference] = await Promise.all([
      prisma.githubCredential.findUnique({
        where: { userId },
        select: { scope: true, updatedAt: true },
      }),
      prisma.repositoryMember.count({
        where: { userId },
      }),
      prisma.userReviewPreference.findUnique({
        where: { userId },
        select: {
          autoReviewOnWebhook: true,
          minSeverity: true,
          includeCustomRules: true,
        },
      }),
    ]);

    return { credential, connectedRepositories, preference };
  },

  async upsertPreferences(userId, update) {
    const saved = await prisma.userReviewPreference.upsert({
      where: { userId },
      create: {
        userId,
        autoReviewOnWebhook:
          update.autoReviewOnWebhook ??
          DEFAULT_REVIEW_PREFERENCES.autoReviewOnWebhook,
        minSeverity:
          update.minSeverity ?? DEFAULT_REVIEW_PREFERENCES.minSeverity,
        includeCustomRules:
          update.includeCustomRules ??
          DEFAULT_REVIEW_PREFERENCES.includeCustomRules,
      },
      update,
      select: {
        autoReviewOnWebhook: true,
        minSeverity: true,
        includeCustomRules: true,
      },
    });

    return saved;
  },
};

export function describeAiProvider(): AiProviderSummary {
  if (env.aiReview.provider === "local") {
    return {
      provider: "local",
      model: null,
      statusLabel: "Active (Local Static Analysis)",
      description:
        "Runs ESLint for JavaScript and Ruff for Python locally with zero external AI API calls.",
    };
  }

  if (env.aiReview.provider === "gemini") {
    return {
      provider: "gemini",
      model: env.aiReview.model,
      statusLabel: "Active (Gemini API)",
      description: `Uses configured Gemini model (${env.aiReview.model}) via server environment settings.`,
    };
  }

  return {
    provider: "mock",
    model: null,
    statusLabel: "Active (Mock Provider)",
    description:
      "Returns deterministic sample findings for development and testing.",
  };
}

export function validatePreferencesUpdate(
  body: unknown,
): Partial<ReviewPreferences> {
  if (typeof body !== "object" || body === null) {
    throw new SettingsValidationError("Request body must be a JSON object");
  }

  const record = body as Record<string, unknown>;
  const update: Partial<ReviewPreferences> = {};

  if ("autoReviewOnWebhook" in record) {
    if (typeof record.autoReviewOnWebhook !== "boolean") {
      throw new SettingsValidationError(
        "autoReviewOnWebhook must be a boolean",
      );
    }
    update.autoReviewOnWebhook = record.autoReviewOnWebhook;
  }

  if ("includeCustomRules" in record) {
    if (typeof record.includeCustomRules !== "boolean") {
      throw new SettingsValidationError("includeCustomRules must be a boolean");
    }
    update.includeCustomRules = record.includeCustomRules;
  }

  if ("minSeverity" in record) {
    if (
      typeof record.minSeverity !== "string" ||
      !SEVERITIES.has(record.minSeverity as FindingSeverity)
    ) {
      throw new SettingsValidationError("minSeverity is invalid");
    }
    update.minSeverity = record.minSeverity as FindingSeverity;
  }

  if (Object.keys(update).length === 0) {
    throw new SettingsValidationError("At least one preference must be provided");
  }

  return update;
}

export async function loadSettingsForUser(
  user: AuthenticatedUser,
  store: SettingsStore = prismaSettingsStore,
  aiProvider: AiProviderSummary = describeAiProvider(),
): Promise<SettingsResponse> {
  const data = await store.loadUserSettingsData(user.id);

  return {
    account: user,
    githubConnection: {
      connected: data.credential !== null,
      login: user.login,
      scope: data.credential?.scope ?? null,
      connectedRepositories: data.connectedRepositories,
      updatedAt: data.credential?.updatedAt.toISOString() ?? null,
    },
    preferences: data.preference ?? { ...DEFAULT_REVIEW_PREFERENCES },
    aiProvider,
  };
}

export async function updatePreferencesForUser(
  userId: string,
  body: unknown,
  store: SettingsStore = prismaSettingsStore,
): Promise<ReviewPreferences> {
  const update = validatePreferencesUpdate(body);
  return store.upsertPreferences(userId, update);
}

export async function loadUserReviewPreferences(
  userId: string,
): Promise<ReviewPreferences> {
  const pref = await prisma.userReviewPreference.findUnique({
    where: { userId },
    select: {
      autoReviewOnWebhook: true,
      minSeverity: true,
      includeCustomRules: true,
    },
  });
  return pref ?? { ...DEFAULT_REVIEW_PREFERENCES };
}
