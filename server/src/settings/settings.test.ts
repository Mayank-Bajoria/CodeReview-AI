import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import { createApp } from "../app.js";
import { mockAiReviewProvider } from "../review/mockProvider.js";
import { runPullRequestReview, type ReviewStore } from "../review/runReview.js";
import type { AiReviewProvider } from "../review/types.js";
import { dispatchWebhookReview } from "../routes/webhooks.js";
import {
  DEFAULT_REVIEW_PREFERENCES,
  loadSettingsForUser,
  SettingsValidationError,
  updatePreferencesForUser,
  type ReviewPreferences,
  type SettingsStore,
} from "./settings.js";

function memorySettingsStore(initialPref: ReviewPreferences | null = null) {
  let savedPref = initialPref;

  const store: SettingsStore = {
    async loadUserSettingsData() {
      return {
        credential: {
          scope: "read:user,repo,user:email",
          updatedAt: new Date("2026-12-21T12:00:00.000Z"),
        },
        connectedRepositories: 2,
        preference: savedPref,
      };
    },
    async upsertPreferences(_userId, update) {
      savedPref = {
        ...(savedPref ?? DEFAULT_REVIEW_PREFERENCES),
        ...update,
      };
      return savedPref;
    },
  };

  return store;
}

describe("settings service", () => {
  it("loads account, GitHub connection without secrets, default preferences, and AI provider", async () => {
    const store = memorySettingsStore();
    const settings = await loadSettingsForUser(
      {
        id: "user_1",
        login: "octocat",
        name: "Octo Cat",
        email: "octo@example.com",
        avatarUrl: "https://avatars.githubusercontent.com/u/1",
      },
      store,
      {
        provider: "local",
        model: null,
        statusLabel: "Active (Local Static Analysis)",
        description: "Runs ESLint and Ruff locally.",
      },
    );

    assert.equal(settings.account.login, "octocat");
    assert.deepEqual(settings.githubConnection, {
      connected: true,
      login: "octocat",
      scope: "read:user,repo,user:email",
      connectedRepositories: 2,
      updatedAt: "2026-12-21T12:00:00.000Z",
    });
    assert.deepEqual(settings.preferences, DEFAULT_REVIEW_PREFERENCES);
    assert.equal(settings.aiProvider.provider, "local");
    assert.equal("accessTokenEnc" in settings.githubConnection, false);
  });

  it("validates and updates review preferences", async () => {
    const store = memorySettingsStore();

    await assert.rejects(
      () => updatePreferencesForUser("user_1", {}, store),
      SettingsValidationError,
    );
    await assert.rejects(
      () => updatePreferencesForUser("user_1", { minSeverity: "EXTREME" }, store),
      SettingsValidationError,
    );
    await assert.rejects(
      () =>
        updatePreferencesForUser(
          "user_1",
          { autoReviewOnWebhook: "yes" },
          store,
        ),
      SettingsValidationError,
    );

    const updated = await updatePreferencesForUser(
      "user_1",
      {
        autoReviewOnWebhook: false,
        minSeverity: "HIGH",
        includeCustomRules: false,
      },
      store,
    );

    assert.deepEqual(updated, {
      autoReviewOnWebhook: false,
      minSeverity: "HIGH",
      includeCustomRules: false,
    });
  });

  it("enforces minSeverity and includeCustomRules in runPullRequestReview", async () => {
    let persistedFindings = 0;

    const reviewStore: ReviewStore = {
      claim: async () => ({ outcome: "run", id: "rev_1", resumed: false }),
      markProcessing: async () => {},
      complete: async (_id, review) => {
        persistedFindings = review.findings.length;
      },
      fail: async () => {},
    };

    const providerWithLowAndHigh: AiReviewProvider = {
      name: "test-provider",
      review: async () => ({
        summary: "Found two issues.",
        qualityScore: 80,
        riskLevel: "HIGH",
        findings: [
          {
            category: "MAINTAINABILITY",
            severity: "LOW",
            title: "Low severity note",
            description: "Minor style issue.",
            filePath: "src/app.ts",
            startLine: 1,
            endLine: 1,
            codeSnippet: null,
            suggestedFix: null,
            confidenceScore: 80,
          },
          {
            category: "SECURITY",
            severity: "HIGH",
            title: "High severity issue",
            description: "Unsafe call.",
            filePath: "src/app.ts",
            startLine: 1,
            endLine: 1,
            codeSnippet: null,
            suggestedFix: null,
            confidenceScore: 95,
          },
        ],
      }),
    };

    await runPullRequestReview({
      userId: "user_1",
      pullRequestId: "cmpr12345678",
      provider: providerWithLowAndHigh,
      findPullRequest: async () => ({
        id: "cmpr12345678",
        headSha: "0123456789abcdef0123456789abcdef01234567",
      }),
      loadChangedFiles: async () => [
        {
          filename: "src/app.ts",
          status: "modified",
          additions: 1,
          deletions: 0,
          changes: 1,
          previousFilename: null,
          patch: "@@ -1,0 +1,1 @@\n+eval('1');",
        },
      ],
      loadEnabledRules: async () => [
        {
          id: "rule_1",
          name: "Ban eval",
          description: "Do not use eval.",
          pattern: "eval(",
          filePattern: null,
          category: "SECURITY",
          severity: "CRITICAL",
          suggestedFix: null,
          enabled: true,
        },
      ],
      loadPreferences: async () => ({
        autoReviewOnWebhook: true,
        minSeverity: "HIGH",
        includeCustomRules: false,
      }),
      store: reviewStore,
    });

    // LOW finding filtered out, custom rule skipped because includeCustomRules is false -> only HIGH remains
    assert.equal(persistedFindings, 1);
  });

  it("skips automatic webhook review when autoReviewOnWebhook is false", async () => {
    let reviewCalled = false;
    await dispatchWebhookReview(
      {
        repositoryId: "repo_1",
        pullRequestId: "pr_1",
        action: "opened",
        headSha: "0123456789abcdef0123456789abcdef01234567",
      },
      {
        findUser: async () => "user_1",
        loadPreferences: async () => ({
          autoReviewOnWebhook: false,
          minSeverity: "INFO",
          includeCustomRules: true,
        }),
        createProvider: () => mockAiReviewProvider,
        runReview: async () => {
          reviewCalled = true;
          return { outcome: "completed", reviewId: "rev_1" };
        },
      },
    );

    assert.equal(reviewCalled, false);
  });
});

describe("settings HTTP routes", () => {
  it("rejects unauthenticated requests to /api/settings", async () => {
    const server = http.createServer(createApp());
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const getRes = await fetch(`http://127.0.0.1:${port}/api/settings`);
      const patchRes = await fetch(
        `http://127.0.0.1:${port}/api/settings/preferences`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoReviewOnWebhook: false }),
        },
      );

      assert.equal(getRes.status, 401);
      assert.equal(patchRes.status, 401);
    } finally {
      server.close();
    }
  });
});
