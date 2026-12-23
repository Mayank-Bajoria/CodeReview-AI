import { prisma } from "../db/prisma.js";
import type { FindingCategory, FindingSeverity } from "../review/types.js";

const CATEGORIES = new Set<FindingCategory>([
  "BUG",
  "SECURITY",
  "PERFORMANCE",
  "MAINTAINABILITY",
  "TESTING",
]);

const SEVERITIES = new Set<FindingSeverity>([
  "INFO",
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
]);

export class RuleValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "RuleValidationError";
  }
}

export class RuleNotFoundError extends Error {
  readonly status = 404;
  constructor() {
    super("Custom rule not found");
    this.name = "RuleNotFoundError";
  }
}

export type StoredCustomRule = {
  id: string;
  repositoryId: string | null;
  repositoryName: string | null;
  name: string;
  description: string;
  pattern: string;
  filePattern: string | null;
  category: FindingCategory;
  severity: FindingSeverity;
  suggestedFix: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CreateCustomRuleInput = {
  repositoryId: string | null;
  name: string;
  description: string;
  pattern: string;
  filePattern: string | null;
  category: FindingCategory;
  severity: FindingSeverity;
  suggestedFix: string | null;
  enabled: boolean;
};

export type UpdateCustomRuleInput = Partial<CreateCustomRuleInput>;

export type ConnectedRepositoryOption = {
  id: string;
  fullName: string;
};

export type CustomRuleStore = {
  listForUser(userId: string): Promise<{
    rules: StoredCustomRule[];
    repositories: ConnectedRepositoryOption[];
  }>;
  userHasRepository(userId: string, repositoryId: string): Promise<boolean>;
  create(userId: string, input: CreateCustomRuleInput): Promise<StoredCustomRule>;
  update(
    userId: string,
    ruleId: string,
    input: UpdateCustomRuleInput,
  ): Promise<StoredCustomRule | null>;
  remove(userId: string, ruleId: string): Promise<boolean>;
};

const ruleSelect = {
  id: true,
  repositoryId: true,
  name: true,
  description: true,
  pattern: true,
  filePattern: true,
  category: true,
  severity: true,
  suggestedFix: true,
  enabled: true,
  createdAt: true,
  updatedAt: true,
  repository: {
    select: { fullName: true },
  },
} as const;

function toStoredRule(record: {
  id: string;
  repositoryId: string | null;
  name: string;
  description: string;
  pattern: string;
  filePattern: string | null;
  category: FindingCategory;
  severity: FindingSeverity;
  suggestedFix: string | null;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  repository: { fullName: string } | null;
}): StoredCustomRule {
  return {
    id: record.id,
    repositoryId: record.repositoryId,
    repositoryName: record.repository?.fullName ?? null,
    name: record.name,
    description: record.description,
    pattern: record.pattern,
    filePattern: record.filePattern,
    category: record.category,
    severity: record.severity,
    suggestedFix: record.suggestedFix,
    enabled: record.enabled,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export const prismaCustomRuleStore: CustomRuleStore = {
  async listForUser(userId) {
    const [rules, repositories] = await Promise.all([
      prisma.customRule.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: ruleSelect,
      }),
      prisma.repository.findMany({
        where: { members: { some: { userId } } },
        orderBy: { fullName: "asc" },
        select: { id: true, fullName: true },
      }),
    ]);

    return {
      rules: rules.map(toStoredRule),
      repositories,
    };
  },

  async userHasRepository(userId, repositoryId) {
    const member = await prisma.repositoryMember.findFirst({
      where: { userId, repositoryId },
      select: { id: true },
    });
    return member !== null;
  },

  async create(userId, input) {
    const created = await prisma.customRule.create({
      data: {
        userId,
        repositoryId: input.repositoryId,
        name: input.name,
        description: input.description,
        pattern: input.pattern,
        filePattern: input.filePattern,
        category: input.category,
        severity: input.severity,
        suggestedFix: input.suggestedFix,
        enabled: input.enabled,
      },
      select: ruleSelect,
    });
    return toStoredRule(created);
  },

  async update(userId, ruleId, input) {
    const existing = await prisma.customRule.findFirst({
      where: { id: ruleId, userId },
      select: { id: true },
    });
    if (!existing) {
      return null;
    }

    const updated = await prisma.customRule.update({
      where: { id: ruleId },
      data: input,
      select: ruleSelect,
    });
    return toStoredRule(updated);
  },

  async remove(userId, ruleId) {
    const deleted = await prisma.customRule.deleteMany({
      where: { id: ruleId, userId },
    });
    return deleted.count > 0;
  },
};

export function validateCreateRuleInput(body: unknown): CreateCustomRuleInput {
  if (typeof body !== "object" || body === null) {
    throw new RuleValidationError("Request body must be a JSON object");
  }
  const record = body as Record<string, unknown>;

  const name = requireBoundedString(record.name, "Rule name", 120);
  const description = requireBoundedString(
    record.description,
    "Rule description",
    2000,
  );
  const pattern = requireBoundedString(record.pattern, "Match pattern", 200);
  const filePattern = optionalBoundedString(
    record.filePattern,
    "File pattern",
    100,
    null,
  );
  const suggestedFix = optionalBoundedString(
    record.suggestedFix,
    "Suggested fix",
    1000,
    null,
  );
  const category = parseEnum(
    record.category ?? "MAINTAINABILITY",
    CATEGORIES,
    "Category",
  );
  const severity = parseEnum(
    record.severity ?? "MEDIUM",
    SEVERITIES,
    "Severity",
  );
  const enabled = parseBoolean(record.enabled, true, "Enabled");
  const repositoryId = parseOptionalId(record.repositoryId, "Repository");

  return {
    repositoryId,
    name,
    description,
    pattern,
    filePattern,
    category,
    severity,
    suggestedFix,
    enabled,
  };
}

export function validateUpdateRuleInput(body: unknown): UpdateCustomRuleInput {
  if (typeof body !== "object" || body === null) {
    throw new RuleValidationError("Request body must be a JSON object");
  }
  const record = body as Record<string, unknown>;
  const update: UpdateCustomRuleInput = {};

  if ("name" in record) {
    update.name = requireBoundedString(record.name, "Rule name", 120);
  }
  if ("description" in record) {
    update.description = requireBoundedString(
      record.description,
      "Rule description",
      2000,
    );
  }
  if ("pattern" in record) {
    update.pattern = requireBoundedString(record.pattern, "Match pattern", 200);
  }
  if ("filePattern" in record) {
    update.filePattern = optionalBoundedString(
      record.filePattern,
      "File pattern",
      100,
      null,
    );
  }
  if ("suggestedFix" in record) {
    update.suggestedFix = optionalBoundedString(
      record.suggestedFix,
      "Suggested fix",
      1000,
      null,
    );
  }
  if ("category" in record) {
    update.category = parseEnum(record.category, CATEGORIES, "Category");
  }
  if ("severity" in record) {
    update.severity = parseEnum(record.severity, SEVERITIES, "Severity");
  }
  if ("enabled" in record) {
    update.enabled = parseBoolean(record.enabled, true, "Enabled");
  }
  if ("repositoryId" in record) {
    update.repositoryId = parseOptionalId(record.repositoryId, "Repository");
  }

  if (Object.keys(update).length === 0) {
    throw new RuleValidationError("At least one field must be provided");
  }

  return update;
}

export async function listCustomRulesForUser(
  userId: string,
  store: CustomRuleStore = prismaCustomRuleStore,
) {
  return store.listForUser(userId);
}

export async function createCustomRuleForUser(
  userId: string,
  body: unknown,
  store: CustomRuleStore = prismaCustomRuleStore,
): Promise<StoredCustomRule> {
  const input = validateCreateRuleInput(body);
  if (input.repositoryId !== null) {
    const allowed = await store.userHasRepository(userId, input.repositoryId);
    if (!allowed) {
      throw new RuleValidationError("Selected repository is not connected");
    }
  }
  return store.create(userId, input);
}

export async function updateCustomRuleForUser(
  userId: string,
  ruleId: string,
  body: unknown,
  store: CustomRuleStore = prismaCustomRuleStore,
): Promise<StoredCustomRule> {
  const input = validateUpdateRuleInput(body);
  if (input.repositoryId !== undefined && input.repositoryId !== null) {
    const allowed = await store.userHasRepository(userId, input.repositoryId);
    if (!allowed) {
      throw new RuleValidationError("Selected repository is not connected");
    }
  }
  const updated = await store.update(userId, ruleId, input);
  if (!updated) {
    throw new RuleNotFoundError();
  }
  return updated;
}

export async function deleteCustomRuleForUser(
  userId: string,
  ruleId: string,
  store: CustomRuleStore = prismaCustomRuleStore,
): Promise<void> {
  const removed = await store.remove(userId, ruleId);
  if (!removed) {
    throw new RuleNotFoundError();
  }
}

export function isRuleId(id: string): boolean {
  return /^c[a-z0-9]{8,32}$/.test(id);
}

function requireBoundedString(
  value: unknown,
  label: string,
  maxLength: number,
): string {
  if (typeof value !== "string") {
    throw new RuleValidationError(`${label} is required`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new RuleValidationError(`${label} is required`);
  }
  if (trimmed.length > maxLength) {
    throw new RuleValidationError(
      `${label} must be ${maxLength} characters or fewer`,
    );
  }
  return trimmed;
}

function optionalBoundedString(
  value: unknown,
  label: string,
  maxLength: number,
  fallback: string | null,
): string | null {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (typeof value !== "string") {
    throw new RuleValidationError(`${label} must be text`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new RuleValidationError(
      `${label} must be ${maxLength} characters or fewer`,
    );
  }
  return trimmed;
}

function parseEnum<T extends string>(
  value: unknown,
  allowed: Set<T>,
  label: string,
): T {
  if (typeof value !== "string" || !allowed.has(value as T)) {
    throw new RuleValidationError(`${label} is invalid`);
  }
  return value as T;
}

function parseBoolean(
  value: unknown,
  fallback: boolean,
  label: string,
): boolean {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "boolean") {
    throw new RuleValidationError(`${label} must be a boolean`);
  }
  return value;
}

function parseOptionalId(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (typeof value !== "string" || !/^c[a-z0-9]{8,32}$/.test(value)) {
    throw new RuleValidationError(`${label} id is invalid`);
  }
  return value;
}
