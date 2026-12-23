import "dotenv/config";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GithubApiError, GithubCredentialError } from "../auth/githubRepositories.js";
import type { ChangedFileInput } from "../pullRequests/preprocessDiff.js";
import { GeminiReviewError } from "./geminiReviewError.js";
import { mockAiReviewProvider } from "./mockProvider.js";
import { runPullRequestReview, type ReviewStore } from "./runReview.js";
import type { AiReviewResult, ReviewFindingDraft } from "./types.js";

const pullRequestId = "cm123abc456def";
const headSha = "0123456789abcdef0123456789abcdef01234567";
const changedFile: ChangedFileInput = {
  filename: "src/app.ts",
  status: "added",
  additions: 1,
  deletions: 0,
  changes: 1,
  previousFilename: null,
  patch: ["@@ -0,0 +1 @@", "+export const ready = true;"].join("\n"),
};

type MemoryReview = {
  id: string;
  commitSha: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  summary: string | null;
  qualityScore: number | null;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | null;
  failureMessage: string | null;
  completedAt: string | null;
  findings: ReviewFindingDraft[];
};

function emptyReview(id: string, commitSha: string): MemoryReview {
  return {
    id,
    commitSha,
    status: "PENDING",
    summary: null,
    qualityScore: null,
    riskLevel: null,
    failureMessage: null,
    completedAt: null,
    findings: [],
  };
}

function memoryStore() {
  const reviews = new Map<string, MemoryReview>();
  const statuses: string[] = [];
  let saved: AiReviewResult | null = null;
  let nextId = 1;
  let queue = Promise.resolve();

  function exclusive<T>(action: () => T): Promise<T> {
    const result = queue.then(action, action);
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  const store: ReviewStore = {
    claim(_pullRequestId, commitSha) {
      return exclusive(() => {
        const existing = reviews.get(commitSha);
        if (!existing) {
          const review = emptyReview(`rev_${nextId}`, commitSha);
          nextId += 1;
          reviews.set(commitSha, review);
          statuses.push(review.status);
          return { outcome: "run" as const, id: review.id, resumed: false };
        }

        if (existing.status !== "FAILED") {
          return { outcome: "existing" as const, id: existing.id };
        }

        existing.status = "PROCESSING";
        existing.summary = null;
        existing.qualityScore = null;
        existing.riskLevel = null;
        existing.failureMessage = null;
        existing.completedAt = null;
        statuses.push(existing.status);
        return { outcome: "run" as const, id: existing.id, resumed: true };
      });
    },
    async markProcessing(reviewId) {
      const review = [...reviews.values()].find((item) => item.id === reviewId);
      if (review) review.status = "PROCESSING";
      statuses.push("PROCESSING");
    },
    async complete(reviewId, review) {
      const stored = [...reviews.values()].find((item) => item.id === reviewId);
      saved = review;
      if (stored) {
        stored.status = "COMPLETED";
        stored.summary = review.summary;
        stored.qualityScore = review.qualityScore;
        stored.riskLevel = review.riskLevel;
        stored.failureMessage = null;
        stored.completedAt = "2026-11-06T16:00:00.000Z";
        stored.findings = review.findings;
      }
      statuses.push("COMPLETED");
    },
    async fail(reviewId, message) {
      const stored = [...reviews.values()].find((item) => item.id === reviewId);
      if (stored) {
        stored.status = "FAILED";
        stored.failureMessage = message;
        stored.completedAt = "2026-11-06T16:00:00.000Z";
      }
      statuses.push("FAILED");
    },
  };

  return {
    store,
    statuses: () => statuses,
    saved: () => saved,
    review: () => reviews.get(headSha) ?? null,
    seed(review: MemoryReview) {
      reviews.set(review.commitSha, review);
    },
  };
}

describe("review orchestration", () => {
  it("reviews a connected pull request with the mock provider", async () => {
    const memory = memoryStore();
    let sawUser = "";

    const result = await runPullRequestReview({
      userId: "user_member",
      pullRequestId,
      provider: mockAiReviewProvider,
      findPullRequest: async (userId) => {
        sawUser = userId;
        return userId === "user_member" ? { id: "pr_1", headSha } : null;
      },
      loadChangedFiles: async () => [changedFile],
      store: memory.store,
    });

    assert.equal(sawUser, "user_member");
    assert.deepEqual(result, { outcome: "completed", reviewId: "rev_1" });
    assert.deepEqual(memory.statuses(), ["PENDING", "PROCESSING", "COMPLETED"]);
    assert.equal(memory.review()?.commitSha, headSha);
    assert.equal(memory.saved()?.qualityScore, 88);
    assert.equal(memory.saved()?.riskLevel, "LOW");
    assert.equal(memory.saved()?.findings[0]?.filePath, "src/app.ts");
    assert.equal(memory.saved()?.findings[0]?.startLine, 1);
  });

  it("does not call the provider for an unconnected pull request or a duplicate commit", async () => {
    const memory = memoryStore();
    let providerCalls = 0;
    const provider = {
      name: "mock",
      async review() {
        providerCalls += 1;
        return {};
      },
    };

    const missing = await runPullRequestReview({
      userId: "user_other",
      pullRequestId,
      provider,
      findPullRequest: async () => null,
      loadChangedFiles: async () => [changedFile],
      store: memory.store,
    });

    memory.seed({
      ...emptyReview("rev_existing", headSha),
      status: "COMPLETED",
    });
    const duplicate = await runPullRequestReview({
      userId: "user_member",
      pullRequestId,
      provider,
      findPullRequest: async () => ({ id: "pr_1", headSha }),
      loadChangedFiles: async () => {
        throw new Error("files should not load");
      },
      store: memory.store,
    });

    assert.deepEqual(missing, { outcome: "not_found" });
    assert.deepEqual(duplicate, { outcome: "duplicate", reviewId: "rev_existing" });
    assert.equal(providerCalls, 0);
  });

  it("marks the review failed without storing untrusted or secret provider output", async () => {
    const memory = memoryStore();
    const secret = "ghp_abcdefghijklmnopqrstuvwxyz123456";

    const result = await runPullRequestReview({
      userId: "user_member",
      pullRequestId,
      provider: {
        name: "mock",
        async review() {
          return {
            summary: `Leak ${secret}`,
            qualityScore: 1000,
            riskLevel: "LOW",
            findings: [],
          };
        },
      },
      findPullRequest: async () => ({ id: "pr_1", headSha }),
      loadChangedFiles: async () => [changedFile],
      store: memory.store,
    });

    assert.equal(result.outcome, "failed");
    assert.equal(memory.review()?.failureMessage, "AI review response is invalid");
    assert.equal(memory.review()?.failureMessage?.includes(secret), false);
    assert.equal(memory.saved(), null);
    assert.deepEqual(memory.statuses(), ["PENDING", "PROCESSING", "FAILED"]);
  });

  it("stores a safe message when GitHub file loading fails", async () => {
    const memory = memoryStore();
    const result = await runPullRequestReview({
      userId: "user_member",
      pullRequestId,
      provider: mockAiReviewProvider,
      findPullRequest: async () => ({ id: "pr_1", headSha }),
      loadChangedFiles: async () => {
        throw new GithubCredentialError("GitHub access expired. Sign in again.");
      },
      store: memory.store,
    });

    assert.equal(result.outcome, "failed");
    if (result.outcome === "failed") {
      assert.equal(result.message, "GitHub access expired. Sign in again.");
    }
    assert.deepEqual(memory.statuses(), ["PENDING", "PROCESSING", "FAILED"]);
  });

  it("retries a failed review on the same record and replaces findings only after success", async () => {
    const memory = memoryStore();
    const previousFinding: ReviewFindingDraft = {
      category: "BUG",
      severity: "HIGH",
      title: "Previous finding",
      description: "Kept until the retry succeeds.",
      filePath: "src/app.ts",
      startLine: 1,
      endLine: 1,
      codeSnippet: null,
      suggestedFix: null,
      confidenceScore: 10,
    };
    memory.seed({
      ...emptyReview("rev_failed", headSha),
      status: "FAILED",
      summary: "Earlier attempt",
      qualityScore: 12,
      riskLevel: "HIGH",
      failureMessage: "GitHub could not find that pull request.",
      completedAt: "2026-11-06T15:00:00.000Z",
      findings: [previousFinding],
    });
    let sawClearedFailure = false;

    const result = await runPullRequestReview({
      userId: "user_member",
      pullRequestId,
      provider: {
        name: "mock",
        async review(input) {
          const current = memory.review();
          sawClearedFailure =
            current?.status === "PROCESSING" &&
            current.summary === null &&
            current.qualityScore === null &&
            current.riskLevel === null &&
            current.failureMessage === null &&
            current.completedAt === null &&
            current.findings.length === 1;
          return mockAiReviewProvider.review(input);
        },
      },
      findPullRequest: async () => ({ id: "pr_1", headSha }),
      loadChangedFiles: async () => [changedFile],
      store: memory.store,
    });

    assert.equal(sawClearedFailure, true);
    assert.deepEqual(result, { outcome: "completed", reviewId: "rev_failed" });
    assert.equal(memory.review()?.status, "COMPLETED");
    assert.equal(memory.review()?.failureMessage, null);
    assert.equal(memory.review()?.qualityScore, 88);
    assert.deepEqual(
      memory.review()?.findings.map((finding) => finding.title),
      ["Sample finding"],
    );
  });

  it("keeps a failed review failed when the retry also fails", async () => {
    const memory = memoryStore();
    const previousFinding: ReviewFindingDraft = {
      category: "BUG",
      severity: "HIGH",
      title: "Previous finding",
      description: "Still present after another failure.",
      filePath: "src/app.ts",
      startLine: 1,
      endLine: 1,
      codeSnippet: null,
      suggestedFix: null,
      confidenceScore: 10,
    };
    memory.seed({
      ...emptyReview("rev_failed", headSha),
      status: "FAILED",
      failureMessage: "Review failed",
      findings: [previousFinding],
    });
    let providerCalls = 0;

    const result = await runPullRequestReview({
      userId: "user_member",
      pullRequestId,
      provider: {
        name: "mock",
        async review() {
          providerCalls += 1;
          return {};
        },
      },
      findPullRequest: async () => ({ id: "pr_1", headSha }),
      loadChangedFiles: async () => {
        throw new GithubApiError(404, "GitHub could not find that pull request.");
      },
      store: memory.store,
    });

    assert.equal(providerCalls, 0);
    assert.deepEqual(result, {
      outcome: "failed",
      reviewId: "rev_failed",
      message: "GitHub could not find that pull request.",
    });
    assert.equal(memory.review()?.status, "FAILED");
    assert.equal(
      memory.review()?.failureMessage,
      "GitHub could not find that pull request.",
    );
    assert.equal(memory.review()?.findings[0]?.title, "Previous finding");
  });

  it("runs only one review when two requests claim the same commit", async () => {
    const memory = memoryStore();
    let providerCalls = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const provider = {
      name: "mock",
      async review(input: Parameters<typeof mockAiReviewProvider.review>[0]) {
        providerCalls += 1;
        await gate;
        return mockAiReviewProvider.review(input);
      },
    };
    const run = () =>
      runPullRequestReview({
        userId: "user_member",
        pullRequestId,
        provider,
        findPullRequest: async () => ({ id: "pr_1", headSha }),
        loadChangedFiles: async () => [changedFile],
        store: memory.store,
      });

    const pending = Promise.all([run(), run()]);
    for (let attempt = 0; attempt < 50 && providerCalls === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(providerCalls, 1);
    release();
    const results = await pending;

    assert.equal(providerCalls, 1);
    assert.equal(results.filter((result) => result.outcome === "completed").length, 1);
    assert.equal(results.filter((result) => result.outcome === "duplicate").length, 1);
    const reviewIds = results.flatMap((result) =>
      result.outcome === "not_found" ? [] : [result.reviewId],
    );
    assert.equal(reviewIds[0], reviewIds[1]);
  });

  it("stores a Gemini failure message without the provider response", async () => {
    const memory = memoryStore();
    const secret = "ghp_abcdefghijklmnopqrstuvwxyz123456";
    const result = await runPullRequestReview({
      userId: "user_member",
      pullRequestId,
      provider: {
        name: "gemini",
        async review() {
          throw new GeminiReviewError("Gemini review request failed.");
        },
      },
      findPullRequest: async () => ({ id: "pr_1", headSha }),
      loadChangedFiles: async () => [changedFile],
      store: memory.store,
    });

    assert.deepEqual(result, {
      outcome: "failed",
      reviewId: "rev_1",
      message: "Gemini review request failed.",
    });
    assert.equal(JSON.stringify(result).includes(secret), false);
    assert.equal(memory.review()?.failureMessage?.includes(secret), false);
  });
});
