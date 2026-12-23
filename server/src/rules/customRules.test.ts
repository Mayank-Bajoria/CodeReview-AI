import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import { createApp } from "../app.js";
import { preprocessChangedFiles } from "../pullRequests/preprocessDiff.js";
import { runPullRequestReview, type ReviewStore } from "../review/runReview.js";
import type { AiReviewProvider } from "../review/types.js";
import {
  createCustomRuleForUser,
  deleteCustomRuleForUser,
  listCustomRulesForUser,
  RuleNotFoundError,
  RuleValidationError,
  updateCustomRuleForUser,
  type CustomRuleStore,
  type StoredCustomRule,
} from "./customRules.js";
import {
  evaluateCustomRules,
  mergeCustomRuleFindings,
  type EvaluableCustomRule,
} from "./evaluateCustomRules.js";

function memoryRuleStore(connectedRepos: Record<string, string[]> = { user_1: ["cmrepo123456"] }) {
  const rules = new Map<string, { userId: string; rule: StoredCustomRule }>();
  let seq = 0;

  const store: CustomRuleStore = {
    async listForUser(userId) {
      const userRules = Array.from(rules.values())
        .filter((entry) => entry.userId === userId)
        .map((entry) => entry.rule);
      const repos = (connectedRepos[userId] ?? []).map((id) => ({
        id,
        fullName: `acme/${id}`,
      }));
      return { rules: userRules, repositories: repos };
    },
    async userHasRepository(userId, repositoryId) {
      return (connectedRepos[userId] ?? []).includes(repositoryId);
    },
    async create(userId, input) {
      seq += 1;
      const now = "2026-12-21T18:00:00.000Z";
      const rule: StoredCustomRule = {
        id: `cmrule00000${seq}`,
        repositoryId: input.repositoryId,
        repositoryName: input.repositoryId ? `acme/${input.repositoryId}` : null,
        name: input.name,
        description: input.description,
        pattern: input.pattern,
        filePattern: input.filePattern,
        category: input.category,
        severity: input.severity,
        suggestedFix: input.suggestedFix,
        enabled: input.enabled,
        createdAt: now,
        updatedAt: now,
      };
      rules.set(rule.id, { userId, rule });
      return rule;
    },
    async update(userId, ruleId, input) {
      const existing = rules.get(ruleId);
      if (!existing || existing.userId !== userId) {
        return null;
      }
      const updated: StoredCustomRule = {
        ...existing.rule,
        ...input,
        repositoryName:
          input.repositoryId !== undefined
            ? input.repositoryId
              ? `acme/${input.repositoryId}`
              : null
            : existing.rule.repositoryName,
        updatedAt: "2026-12-21T18:05:00.000Z",
      };
      rules.set(ruleId, { userId, rule: updated });
      return updated;
    },
    async remove(userId, ruleId) {
      const existing = rules.get(ruleId);
      if (!existing || existing.userId !== userId) {
        return false;
      }
      rules.delete(ruleId);
      return true;
    },
  };

  return store;
}

describe("custom rules CRUD & ownership", () => {
  it("validates rule fields and repository ownership on create/update", async () => {
    const store = memoryRuleStore();

    await assert.rejects(
      () =>
        createCustomRuleForUser(
          "user_1",
          { name: " ", description: "desc", pattern: "console.log" },
          store,
        ),
      RuleValidationError,
    );

    await assert.rejects(
      () =>
        createCustomRuleForUser(
          "user_1",
          {
            name: "No console.log",
            description: "Remove console.log",
            pattern: "console.log",
            severity: "EXTREME",
          },
          store,
        ),
      RuleValidationError,
    );

    await assert.rejects(
      () =>
        createCustomRuleForUser(
          "user_1",
          {
            name: "No console.log",
            description: "Remove console.log",
            pattern: "console.log",
            repositoryId: "cmunconnected99",
          },
          store,
        ),
      RuleValidationError,
    );
  });

  it("supports create, list, update, enable/disable, delete, and user isolation", async () => {
    const store = memoryRuleStore();

    const created = await createCustomRuleForUser(
      "user_1",
      {
        name: "Avoid console.log",
        description: "Remove debug logging before merge.",
        pattern: "console.log",
        filePattern: ".js",
        category: "MAINTAINABILITY",
        severity: "MEDIUM",
        suggestedFix: "Use a structured logger or remove the log.",
        repositoryId: "cmrepo123456",
      },
      store,
    );
    assert.equal(created.enabled, true);
    assert.equal(created.repositoryName, "acme/cmrepo123456");

    const listedUser1 = await listCustomRulesForUser("user_1", store);
    const listedUser2 = await listCustomRulesForUser("user_2", store);
    assert.equal(listedUser1.rules.length, 1);
    assert.equal(listedUser2.rules.length, 0);

    // Ownership enforcement
    await assert.rejects(
      () =>
        updateCustomRuleForUser("user_2", created.id, { enabled: false }, store),
      RuleNotFoundError,
    );
    await assert.rejects(
      () => deleteCustomRuleForUser("user_2", created.id, store),
      RuleNotFoundError,
    );

    // Disable and rename
    const updated = await updateCustomRuleForUser(
      "user_1",
      created.id,
      { enabled: false, severity: "HIGH" },
      store,
    );
    assert.equal(updated.enabled, false);
    assert.equal(updated.severity, "HIGH");

    // Delete
    await deleteCustomRuleForUser("user_1", created.id, store);
    const afterDelete = await listCustomRulesForUser("user_1", store);
    assert.equal(afterDelete.rules.length, 0);
  });
});

describe("custom rules execution in review engine", () => {
  it("evaluates enabled rules, skips disabled rules, and avoids duplicate findings", () => {
    const preprocessed = preprocessChangedFiles([
      {
        filename: "src/app.js",
        status: "modified",
        additions: 2,
        deletions: 0,
        changes: 2,
        previousFilename: null,
        patch: "@@ -1,2 +1,4 @@\n export function run() {\n+  console.log('debug');\n+  // TODO: clean up\n }",
      },
      {
        filename: "README.md",
        status: "modified",
        additions: 1,
        deletions: 0,
        changes: 1,
        previousFilename: null,
        patch: "@@ -1,1 +1,2 @@\n # Title\n+console.log('docs');",
      },
    ]);

    const rules: EvaluableCustomRule[] = [
      {
        id: "r1",
        name: "Avoid console.log",
        description: "Remove console.log",
        pattern: "console.log",
        filePattern: ".js",
        category: "MAINTAINABILITY",
        severity: "MEDIUM",
        suggestedFix: "Remove console.log",
        enabled: true,
      },
      {
        id: "r2",
        name: "No TODO comments",
        description: "Resolve TODO before merge",
        pattern: "TODO",
        filePattern: null,
        category: "MAINTAINABILITY",
        severity: "LOW",
        suggestedFix: null,
        enabled: false,
      },
    ];

    const customFindings = evaluateCustomRules(preprocessed, rules);
    assert.equal(customFindings.length, 1);
    assert.equal(customFindings[0]?.filePath, "src/app.js");
    assert.equal(customFindings[0]?.startLine, 2);
    assert.equal(customFindings[0]?.title, "Avoid console.log");

    // Merging with clean base review deducts quality score and updates summary
    const merged = mergeCustomRuleFindings(
      {
        summary: "Local static analysis found no issues in the changed files.",
        qualityScore: 100,
        riskLevel: "LOW",
        findings: [],
      },
      customFindings,
    );
    assert.equal(merged.qualityScore, 90);
    assert.equal(merged.riskLevel, "MEDIUM");
    assert.equal(merged.findings.length, 1);

    // Duplicate finding already present in base review is not added twice
    const deduped = mergeCustomRuleFindings(
      {
        summary: "Base review",
        qualityScore: 90,
        riskLevel: "MEDIUM",
        findings: [customFindings[0]!],
      },
      customFindings,
    );
    assert.equal(deduped.findings.length, 1);
  });

  it("integrates custom rules into runPullRequestReview and persists findings", async () => {
    let completedFindingsCount = 0;
    let completedScore: number | null = null;

    const store: ReviewStore = {
      claim: async () => ({ outcome: "run", id: "rev_1", resumed: false }),
      markProcessing: async () => {},
      complete: async (_id, result) => {
        completedFindingsCount = result.findings.length;
        completedScore = result.qualityScore;
      },
      fail: async () => {},
    };

    const cleanProvider: AiReviewProvider = {
      name: "clean-mock",
      review: async () => ({
        summary: "No issues found.",
        qualityScore: 100,
        riskLevel: "LOW",
        findings: [],
      }),
    };

    const result = await runPullRequestReview({
      userId: "user_1",
      pullRequestId: "cmpr12345678",
      provider: cleanProvider,
      findPullRequest: async () => ({
        id: "cmpr12345678",
        headSha: "0123456789abcdef0123456789abcdef01234567",
        repositoryId: "cmrepo123456",
      }),
      loadChangedFiles: async () => [
        {
          filename: "src/index.ts",
          status: "modified",
          additions: 1,
          deletions: 0,
          changes: 1,
          previousFilename: null,
          patch: "@@ -1,0 +1,1 @@\n+eval('1+1');",
        },
      ],
      loadEnabledRules: async () => [
        {
          id: "rule_sec",
          name: "Ban eval",
          description: "Do not use eval().",
          pattern: "eval(",
          filePattern: ".ts",
          category: "SECURITY",
          severity: "CRITICAL",
          suggestedFix: "Replace eval() with safe parsing.",
          enabled: true,
        },
      ],
      store,
    });

    assert.deepEqual(result, { outcome: "completed", reviewId: "rev_1" });
    assert.equal(completedFindingsCount, 1);
    assert.equal(completedScore, 75);
  });
});

describe("custom rules HTTP routes", () => {
  it("rejects unauthenticated requests to /api/rules", async () => {
    const server = http.createServer(createApp());
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const listRes = await fetch(`http://127.0.0.1:${port}/api/rules`);
      const createRes = await fetch(`http://127.0.0.1:${port}/api/rules`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Test" }),
      });

      assert.equal(listRes.status, 401);
      assert.equal(createRes.status, 401);
    } finally {
      server.close();
    }
  });
});
