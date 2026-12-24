import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import express from "express";
import { createApp } from "../app.js";
import {
  createRequireAgentAuth,
  requireAgentScope,
} from "../middleware/requireAgentAuth.js";
import {
  publishReviewToGithub,
  PublishValidationError,
} from "../review/publishReview.js";
import {
  ApprovalValidationError,
  preparePublishApproval,
  verifyAndConsumePublishApproval,
  type PublishApprovalStore,
} from "./publishApproval.js";
import { checkAgentRateLimit, type RateLimitStore } from "./rateLimit.js";
import {
  parsePullRequestTarget,
  PullRequestTargetError,
} from "./resolvePullRequest.js";
import {
  AgentTokenNotFoundError,
  AgentTokenValidationError,
  authenticateAgentToken,
  createAgentTokenForUser,
  revokeAgentTokenForUser,
  type AgentTokenRecord,
  type AgentTokenStore,
  type StoredAgentTokenSummary,
} from "./tokens.js";

function memoryTokenStore() {
  const byId = new Map<
    string,
    {
      userId: string;
      tokenHash: string;
      summary: StoredAgentTokenSummary;
      expiresAt: Date;
      lastUsedAt: Date | null;
      revokedAt: Date | null;
    }
  >();
  let seq = 0;
  let touchCalls = 0;

  const store: AgentTokenStore = {
    async listByUser(userId) {
      return Array.from(byId.values())
        .filter((item) => item.userId === userId)
        .map((item) => item.summary);
    },
    async create(input) {
      seq += 1;
      const id = `cmtok00000${seq}`;
      const summary: StoredAgentTokenSummary = {
        id,
        name: input.name,
        prefix: input.prefix,
        scopes: input.scopes,
        expiresAt: input.expiresAt.toISOString(),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: "2026-12-25T00:00:00.000Z",
      };
      byId.set(id, {
        userId: input.userId,
        tokenHash: input.tokenHash,
        summary,
        expiresAt: input.expiresAt,
        lastUsedAt: null,
        revokedAt: null,
      });
      return summary;
    },
    async revoke(userId, tokenId, now) {
      const entry = byId.get(tokenId);
      if (!entry || entry.userId !== userId) return false;
      entry.revokedAt = now;
      entry.summary.revokedAt = now.toISOString();
      return true;
    },
    async findByHash(tokenHash): Promise<AgentTokenRecord | null> {
      const entry = Array.from(byId.values()).find(
        (item) => item.tokenHash === tokenHash,
      );
      if (!entry) return null;
      return {
        id: entry.summary.id,
        userId: entry.userId,
        scopes: entry.summary.scopes,
        expiresAt: entry.expiresAt,
        lastUsedAt: entry.lastUsedAt,
        revokedAt: entry.revokedAt,
        user: {
          id: entry.userId,
          login: "octocat",
          name: "Octo Cat",
          email: null,
          avatarUrl: null,
        },
      };
    },
    async touchLastUsed(tokenId, now, cutoff) {
      const entry = byId.get(tokenId);
      if (!entry) return;
      if (entry.lastUsedAt === null || entry.lastUsedAt < cutoff) {
        touchCalls += 1;
        entry.lastUsedAt = now;
        entry.summary.lastUsedAt = now.toISOString();
      }
    },
  };

  return { store, getTouchCalls: () => touchCalls };
}

describe("agent tokens & auth", () => {
  it("validates token creation, enforces expiration/revocation, and throttles lastUsedAt", async () => {
    const { store, getTouchCalls } = memoryTokenStore();
    const t0 = new Date("2026-12-25T00:00:00.000Z");

    await assert.rejects(
      () => createAgentTokenForUser("user_1", { name: "", scopes: ["review"] }, store),
      AgentTokenValidationError,
    );
    await assert.rejects(
      () => createAgentTokenForUser("user_1", { name: "bad", scopes: ["admin"] }, store),
      AgentTokenValidationError,
    );

    const { token, rawToken } = await createAgentTokenForUser(
      "user_1",
      { name: "Claude Code", scopes: ["review"], expiresInDays: 7 },
      store,
      t0,
    );
    assert.equal(rawToken.startsWith("crai_"), true);
    assert.deepEqual(token.scopes, ["review"]);

    // First auth touches lastUsedAt
    const auth1 = await authenticateAgentToken(
      rawToken,
      store,
      new Date("2026-12-25T00:01:00.000Z"),
    );
    assert.equal(auth1?.user.id, "user_1");
    assert.equal(getTouchCalls(), 1);

    // Within 5 minutes -> throttled (no DB write)
    const auth2 = await authenticateAgentToken(
      rawToken,
      store,
      new Date("2026-12-25T00:03:00.000Z"),
    );
    assert.equal(auth2?.user.id, "user_1");
    assert.equal(getTouchCalls(), 1);

    // After 5 minutes -> updates lastUsedAt
    await authenticateAgentToken(
      rawToken,
      store,
      new Date("2026-12-25T00:07:00.000Z"),
    );
    assert.equal(getTouchCalls(), 2);

    // Expired token rejected
    const expired = await authenticateAgentToken(
      rawToken,
      store,
      new Date("2027-01-02T00:00:00.000Z"),
    );
    assert.equal(expired, null);

    // Cross-user revocation rejected
    await assert.rejects(
      () => revokeAgentTokenForUser("user_other", token.id, store),
      AgentTokenNotFoundError,
    );

    // Owner revocation works and invalidates token
    await revokeAgentTokenForUser("user_1", token.id, store, t0);
    const afterRevoke = await authenticateAgentToken(rawToken, store, t0);
    assert.equal(afterRevoke, null);
  });

  it("never falls back to browser sessions and enforces scopes", async () => {
    const { store } = memoryTokenStore();
    const { rawToken } = await createAgentTokenForUser(
      "user_1",
      { name: "Review only", scopes: ["review"] },
      store,
    );

    const app = express();
    app.use((req, _res, next) => {
      // Simulate an active browser session cookie on the request
      req.session = { userId: "user_1" } as unknown as typeof req.session;
      next();
    });
    app.post(
      "/agent/review",
      createRequireAgentAuth(store),
      requireAgentScope("review"),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    app.post(
      "/agent/publish",
      createRequireAgentAuth(store),
      requireAgentScope("publish"),
      (_req, res) => res.status(200).json({ ok: true }),
    );

    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const { port } = server.address() as { port: number };

    try {
      // No Bearer header -> 401 even though req.session.userId is set
      const noToken = await fetch(`http://127.0.0.1:${port}/agent/review`, {
        method: "POST",
      });
      assert.equal(noToken.status, 401);

      // Valid review-only token -> 200 on review, 403 on publish
      const reviewRes = await fetch(`http://127.0.0.1:${port}/agent/review`, {
        method: "POST",
        headers: { Authorization: `Bearer ${rawToken}` },
      });
      assert.equal(reviewRes.status, 200);

      const publishRes = await fetch(`http://127.0.0.1:${port}/agent/publish`, {
        method: "POST",
        headers: { Authorization: `Bearer ${rawToken}` },
      });
      assert.equal(publishRes.status, 403);
    } finally {
      server.close();
    }
  });

  it("rejects Bearer tokens on browser-only /api/settings/agent-tokens and unauthenticated /api/agent/*", async () => {
    const server = http.createServer(createApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const { port } = server.address() as { port: number };

    try {
      const agentNoAuth = await fetch(
        `http://127.0.0.1:${port}/api/agent/pull-requests/resolve`,
        { method: "POST" },
      );
      assert.equal(agentNoAuth.status, 401);

      const bearerOnSettings = await fetch(
        `http://127.0.0.1:${port}/api/settings/agent-tokens`,
        { headers: { Authorization: "Bearer crai_fake_token" } },
      );
      assert.equal(bearerOnSettings.status, 403);
    } finally {
      server.close();
    }
  });
});

describe("agent rate limiter", () => {
  it("enforces atomic fixed-window limit and calculates Retry-After", async () => {
    const counts = new Map<string, number>();
    const store: RateLimitStore = {
      async incrementWindow(tokenId, windowStart) {
        const key = `${tokenId}:${windowStart.toISOString()}`;
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return next;
      },
      async cleanupExpired() {},
    };

    const nowMs = Date.parse("2026-12-25T00:00:45.000Z"); // 15s left in minute
    const r1 = await checkAgentRateLimit("tok_1", {
      store,
      nowMs,
      maxRequests: 2,
    });
    const r2 = await checkAgentRateLimit("tok_1", {
      store,
      nowMs,
      maxRequests: 2,
    });
    const r3 = await checkAgentRateLimit("tok_1", {
      store,
      nowMs,
      maxRequests: 2,
    });

    assert.deepEqual(r1, { allowed: true, remaining: 1, limit: 2 });
    assert.deepEqual(r2, { allowed: true, remaining: 0, limit: 2 });
    assert.deepEqual(r3, { allowed: false, retryAfterSeconds: 15, limit: 2 });
  });
});

describe("strict PR target validation", () => {
  it("accepts clean GitHub PR URLs and valid owner/repo/number", () => {
    assert.deepEqual(
      parsePullRequestTarget({
        prUrl: "https://github.com/Mayank-Bajoria/CodeReview-AI/pull/4",
      }),
      { owner: "Mayank-Bajoria", repo: "CodeReview-AI", number: 4 },
    );

    assert.deepEqual(
      parsePullRequestTarget({ owner: "octocat", repo: "hello.world", number: 12 }),
      { owner: "octocat", repo: "hello.world", number: 12 },
    );
  });

  it("rejects dot segments, non-github hosts, extra path segments, and query strings", () => {
    const invalidInputs = [
      { prUrl: "http://github.com/owner/repo/pull/1" },
      { prUrl: "https://evil.example.com/owner/repo/pull/1" },
      { prUrl: "https://github.com/owner/repo/pull/1/files" },
      { prUrl: "https://github.com/owner/repo/pull/1?w=1" },
      { prUrl: "https://github.com/../repo/pull/1" },
      { prUrl: "https://github.com/owner/../pull/1" },
      { owner: ".", repo: "repo", number: 1 },
      { owner: "owner", repo: "..", number: 1 },
      { owner: "owner", repo: "repo", number: 0 },
    ];

    for (const input of invalidInputs) {
      assert.throws(() => parsePullRequestTarget(input), PullRequestTargetError);
    }
  });
});

describe("server-enforced publish approval & selective publish", () => {
  it("binds single-use approval to user, PR, review, commitSha, and findingIds", async () => {
    const approvals = new Map<
      string,
      {
        id: string;
        userId: string;
        pullRequestId: string;
        reviewId: string;
        commitSha: string;
        findingIds: string[];
        confirmationCode: string;
        expiresAt: Date;
        consumedAt: Date | null;
      }
    >();

    const store: PublishApprovalStore = {
      async loadReviewForApproval(userId, pullRequestId, reviewId) {
        if (userId !== "user_1" || pullRequestId !== "pr_1" || reviewId !== "rev_1") {
          return null;
        }
        return {
          id: "rev_1",
          status: "COMPLETED",
          commitSha: "0123456789abcdef0123456789abcdef01234567",
          githubReviewId: null,
          findings: [{ id: "f_1" }, { id: "f_2" }],
        };
      },
      async createApproval(input) {
        const id = "appr_1";
        approvals.set(id, { id, ...input, consumedAt: null });
        return { id, expiresAt: input.expiresAt };
      },
      async findApproval(approvalId, userId) {
        const row = approvals.get(approvalId);
        return row && row.userId === userId ? row : null;
      },
      async consumeApproval(approvalId, userId, now) {
        const row = approvals.get(approvalId);
        if (!row || row.userId !== userId || row.consumedAt !== null || row.expiresAt <= now) {
          return false;
        }
        row.consumedAt = now;
        return true;
      },
    };

    const now = new Date("2026-12-25T00:00:00.000Z");

    // Rejects finding ID belonging to another review/user
    await assert.rejects(
      () =>
        preparePublishApproval({
          userId: "user_1",
          pullRequestId: "pr_1",
          reviewId: "rev_1",
          findingIds: ["f_other_user"],
          store,
          now,
        }),
      ApprovalValidationError,
    );

    const prepared = await preparePublishApproval({
      userId: "user_1",
      pullRequestId: "pr_1",
      reviewId: "rev_1",
      findingIds: ["f_1"],
      store,
      now,
    });
    assert.deepEqual(prepared.findingIds, ["f_1"]);

    // Rejects mismatched commitSha or findingIds or cross-user
    await assert.rejects(
      () =>
        verifyAndConsumePublishApproval({
          userId: "user_2",
          pullRequestId: "pr_1",
          reviewId: "rev_1",
          commitSha: prepared.commitSha,
          approvalId: prepared.approvalId,
          confirmationCode: prepared.confirmationCode,
          store,
          now,
        }),
      ApprovalValidationError,
    );
    await assert.rejects(
      () =>
        verifyAndConsumePublishApproval({
          userId: "user_1",
          pullRequestId: "pr_1",
          reviewId: "rev_1",
          commitSha: "ffffffffffffffffffffffffffffffffffffffff",
          approvalId: prepared.approvalId,
          confirmationCode: prepared.confirmationCode,
          store,
          now,
        }),
      ApprovalValidationError,
    );

    // Valid consumption succeeds once and cannot be replayed
    const consumedIds = await verifyAndConsumePublishApproval({
      userId: "user_1",
      pullRequestId: "pr_1",
      reviewId: "rev_1",
      commitSha: prepared.commitSha,
      approvalId: prepared.approvalId,
      confirmationCode: prepared.confirmationCode,
      requestedFindingIds: ["f_1"],
      store,
      now,
    });
    assert.deepEqual(consumedIds, ["f_1"]);

    await assert.rejects(
      () =>
        verifyAndConsumePublishApproval({
          userId: "user_1",
          pullRequestId: "pr_1",
          reviewId: "rev_1",
          commitSha: prepared.commitSha,
          approvalId: prepared.approvalId,
          confirmationCode: prepared.confirmationCode,
          store,
          now,
        }),
      ApprovalValidationError,
    );
  });

  it("publishes only approved findingIds as COMMENT and rejects unknown findingIds", async () => {
    let submittedCommentsCount = 0;
    let submittedEvent = "";

    const baseArgs = {
      userId: "user_1",
      pullRequestId: "pr_1",
      reviewId: "rev_1",
      loadAccessToken: async () => "ghp_test_token",
      loadReviewWithFindings: async () => ({
        id: "rev_1",
        status: "COMPLETED",
        commitSha: "0123456789abcdef0123456789abcdef01234567",
        githubReviewId: null,
        publishedAt: null,
        pullRequest: {
          number: 2,
          owner: "acme",
          name: "api",
          headSha: "0123456789abcdef0123456789abcdef01234567",
        },
        findings: [
          {
            id: "f_1",
            filePath: "src/a.js",
            startLine: 1,
            endLine: 1,
            category: "BUG",
            severity: "HIGH",
            title: "First finding",
            description: "First",
            suggestedFix: null,
          },
          {
            id: "f_2",
            filePath: "src/a.js",
            startLine: 2,
            endLine: 2,
            category: "MAINTAINABILITY",
            severity: "LOW",
            title: "Second finding",
            description: "Second",
            suggestedFix: null,
          },
        ],
      }),
      loadChangedFiles: async () => [
        {
          filename: "src/a.js",
          status: "modified",
          additions: 2,
          deletions: 0,
          changes: 2,
          previousFilename: null,
          patch: "@@ -1,0 +1,2 @@\n+const a = 1;\n+const b = 2;",
        },
      ],
      verifyHeadCommit: async () => "0123456789abcdef0123456789abcdef01234567",
      submitGithubReview: async (
        _token: string,
        _pr: unknown,
        _sha: string,
        comments: unknown[],
      ) => {
        submittedCommentsCount = comments.length;
        submittedEvent = "COMMENT";
        return { id: "999", html_url: "https://github.com/acme/api/pull/2#pullrequestreview-999" };
      },
      markPublished: async () => {},
    };

    await assert.rejects(
      () => publishReviewToGithub({ ...baseArgs, findingIds: ["f_unknown"] }),
      PublishValidationError,
    );

    const result = await publishReviewToGithub({
      ...baseArgs,
      findingIds: ["f_1"],
    });
    assert.equal(submittedCommentsCount, 1);
    assert.equal(submittedEvent, "COMMENT");
    assert.equal(result.commentsPublished, 1);
  });
});
