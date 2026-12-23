import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import { createApp } from "../app.js";
import { listPullRequestReviews, triggerPullRequestReview } from "./reviewHttp.js";
import type { StoredReviewRecord } from "./prismaReviewStore.js";

const pullRequestId = "cm123abc456def";

function review(overrides: Partial<StoredReviewRecord> = {}): StoredReviewRecord {
  return {
    id: "rev_1",
    status: "COMPLETED",
    commitSha: "0123456789abcdef0123456789abcdef01234567",
    summary: "Mock review completed without calling an AI provider.",
    qualityScore: 88,
    riskLevel: "LOW",
    issuesFound: 1,
    failureMessage: null,
    completedAt: "2026-11-06T16:00:00.000Z",
    createdAt: "2026-11-06T16:00:00.000Z",
    githubReviewId: null,
    publishedAt: null,
    findings: [
      {
        id: "finding_1",
        category: "MAINTAINABILITY",
        severity: "INFO",
        title: "Sample finding",
        description: "Deterministic sample.",
        filePath: "src/app.ts",
        startLine: 1,
        endLine: 1,
        codeSnippet: null,
        suggestedFix: null,
        confidenceScore: 75,
        status: "OPEN",
      },
    ],
    ...overrides,
  };
}

describe("pull request review API", () => {
  it("returns the saved review after a successful trigger", async () => {
    const saved = review();
    let calls = 0;
    const response = await triggerPullRequestReview({
      userId: "user_member",
      pullRequestId,
      runReview: async (userId) => {
        calls += 1;
        assert.equal(userId, "user_member");
        return { outcome: "completed", reviewId: saved.id };
      },
      loadReview: async () => saved,
    });

    assert.equal(calls, 1);
    assert.equal(response.httpStatus, 200);
    assert.deepEqual(response.body, { review: saved });
  });

  it("returns 404 when the pull request is not connected to the user", async () => {
    const response = await triggerPullRequestReview({
      userId: "user_other",
      pullRequestId,
      runReview: async () => ({ outcome: "not_found" }),
      loadReview: async () => {
        throw new Error("review should not load");
      },
    });

    assert.equal(response.httpStatus, 404);
    assert.deepEqual(response.body, {
      error: { message: "Pull request not found", status: 404 },
    });
  });

  it("returns an existing completed review for the same commit", async () => {
    const existing = review();
    let providerBoundaryCalls = 0;
    const response = await triggerPullRequestReview({
      userId: "user_member",
      pullRequestId,
      runReview: async () => {
        providerBoundaryCalls += 1;
        return { outcome: "duplicate", reviewId: existing.id };
      },
      loadReview: async () => existing,
    });

    assert.equal(providerBoundaryCalls, 1);
    assert.equal(response.httpStatus, 200);
    assert.deepEqual(response.body, { review: existing });
  });

  it("returns 409 while a review is still processing", async () => {
    const response = await triggerPullRequestReview({
      userId: "user_member",
      pullRequestId,
      runReview: async () => ({ outcome: "duplicate", reviewId: "rev_1" }),
      loadReview: async () => review({ status: "PROCESSING", summary: null, qualityScore: null, riskLevel: null, findings: [], issuesFound: 0, completedAt: null }),
    });

    assert.equal(response.httpStatus, 409);
    assert.deepEqual(response.body, {
      error: { message: "A review is already in progress", status: 409 },
    });
  });

  it("returns review history newest first for a connected pull request", async () => {
    const newer = review({ id: "rev_new", createdAt: "2026-11-06T18:00:00.000Z" });
    const older = review({ id: "rev_old", createdAt: "2026-11-06T17:00:00.000Z" });
    const response = await listPullRequestReviews({
      userId: "user_member",
      pullRequestId,
      listReviews: async () => [newer, older],
    });

    assert.equal(response.httpStatus, 200);
    assert.deepEqual(response.body, { reviews: [newer, older] });
  });

  it("hides review history for an unconnected pull request", async () => {
    const response = await listPullRequestReviews({
      userId: "user_other",
      pullRequestId,
      listReviews: async () => null,
    });

    assert.equal(response.httpStatus, 404);
  });

  it("returns 502 for a provider or GitHub failure and 500 without leaking unexpected errors", async () => {
    const failed = await triggerPullRequestReview({
      userId: "user_member",
      pullRequestId,
      runReview: async () => ({
        outcome: "failed",
        reviewId: "rev_1",
        message: "GitHub access expired. Sign in again.",
      }),
      loadReview: async () => review(),
    });
    const secret = "ghp_abcdefghijklmnopqrstuvwxyz123456";
    const unexpected = await triggerPullRequestReview({
      userId: "user_member",
      pullRequestId,
      runReview: async () => {
        throw new Error(secret);
      },
      loadReview: async () => review(),
    });

    assert.equal(failed.httpStatus, 502);
    assert.deepEqual(failed.body, {
      error: { message: "GitHub access expired. Sign in again.", status: 502 },
    });
    assert.equal(unexpected.httpStatus, 500);
    assert.equal(JSON.stringify(unexpected.body).includes(secret), false);
  });
});

describe("pull request review routes", () => {
  it("rejects unauthenticated review requests", async () => {
    const server = http.createServer(createApp());
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const trigger = await fetch(
        `http://127.0.0.1:${port}/api/pull-requests/${pullRequestId}/review`,
        { method: "POST" },
      );
      const history = await fetch(
        `http://127.0.0.1:${port}/api/pull-requests/${pullRequestId}/reviews`,
      );

      assert.equal(trigger.status, 401);
      assert.deepEqual(await trigger.json(), {
        error: { message: "Authentication required", status: 401 },
      });
      assert.equal(history.status, 401);
      assert.deepEqual(await history.json(), {
        error: { message: "Authentication required", status: 401 },
      });
    } finally {
      server.close();
    }
  });
});
