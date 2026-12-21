import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import { createApp } from "../app.js";
import {
  formatAnalyticsResponse,
  loadAnalyticsForUser,
  parseAnalyticsRange,
  rangeSinceDate,
  type AnalyticsRawData,
  type AnalyticsStore,
} from "./analytics.js";

function emptyRaw(): AnalyticsRawData {
  return {
    reviews: [],
    severityCounts: [],
    categoryCounts: [],
    repositories: [],
  };
}

describe("analytics service", () => {
  it("parses date ranges and computes cutoff dates", () => {
    assert.equal(parseAnalyticsRange(undefined), "30d");
    assert.equal(parseAnalyticsRange(""), "30d");
    assert.equal(parseAnalyticsRange("7d"), "7d");
    assert.equal(parseAnalyticsRange("90d"), "90d");
    assert.equal(parseAnalyticsRange("all"), "all");
    assert.deepEqual(parseAnalyticsRange("14d"), {
      error: "Range must be one of 7d, 30d, 90d, or all",
    });

    const now = new Date("2026-12-21T12:00:00.000Z");
    assert.equal(rangeSinceDate("all", now), null);
    assert.equal(
      rangeSinceDate("7d", now)?.toISOString(),
      "2026-12-14T12:00:00.000Z",
    );
  });

  it("handles empty workspace data safely", async () => {
    const store: AnalyticsStore = {
      loadUserAnalytics: async () => emptyRaw(),
    };

    const result = await loadAnalyticsForUser("user_empty", "30d", store);

    assert.equal(result.range, "30d");
    assert.deepEqual(result.summary, {
      totalReviews: 0,
      completedReviews: 0,
      failedReviews: 0,
      totalIssues: 0,
      averageQualityScore: null,
    });
    assert.deepEqual(result.trends, []);
    assert.deepEqual(result.repositoryStats, []);
    assert.equal(result.issuesBySeverity.length, 5);
    assert.equal(
      result.issuesBySeverity.every((item) => item.count === 0),
      true,
    );
    assert.equal(result.issuesByCategory.length, 5);
    assert.equal(
      result.issuesByCategory.every((item) => item.count === 0),
      true,
    );
  });

  it("aggregates daily trends, severity/category breakdowns, and repository stats", () => {
    const raw: AnalyticsRawData = {
      repositories: [
        { id: "repo_1", fullName: "acme/api", language: "TypeScript" },
        { id: "repo_2", fullName: "acme/web", language: "JavaScript" },
      ],
      reviews: [
        {
          id: "rev_1",
          status: "COMPLETED",
          qualityScore: 80,
          issuesFound: 2,
          completedAt: new Date("2026-12-19T10:00:00.000Z"),
          createdAt: new Date("2026-12-19T09:59:00.000Z"),
          repositoryId: "repo_1",
          repositoryFullName: "acme/api",
        },
        {
          id: "rev_2",
          status: "COMPLETED",
          qualityScore: 100,
          issuesFound: 0,
          completedAt: new Date("2026-12-19T15:00:00.000Z"),
          createdAt: new Date("2026-12-19T14:59:00.000Z"),
          repositoryId: "repo_1",
          repositoryFullName: "acme/api",
        },
        {
          id: "rev_3",
          status: "FAILED",
          qualityScore: null,
          issuesFound: 0,
          completedAt: null,
          createdAt: new Date("2026-12-20T08:00:00.000Z"),
          repositoryId: "repo_2",
          repositoryFullName: "acme/web",
        },
        {
          id: "rev_4",
          status: "COMPLETED",
          qualityScore: 65,
          issuesFound: 3,
          completedAt: new Date("2026-12-21T11:00:00.000Z"),
          createdAt: new Date("2026-12-21T10:59:00.000Z"),
          repositoryId: "repo_1",
          repositoryFullName: "acme/api",
        },
      ],
      severityCounts: [
        { severity: "HIGH", count: 2 },
        { severity: "MEDIUM", count: 3 },
      ],
      categoryCounts: [
        { category: "SECURITY", count: 1 },
        { category: "MAINTAINABILITY", count: 4 },
      ],
    };

    const result = formatAnalyticsResponse(raw, "7d");

    assert.deepEqual(result.summary, {
      totalReviews: 4,
      completedReviews: 3,
      failedReviews: 1,
      totalIssues: 5,
      averageQualityScore: 81.7,
    });
    assert.deepEqual(result.trends, [
      {
        date: "2026-12-19",
        totalReviews: 2,
        completedReviews: 2,
        failedReviews: 0,
        totalIssues: 2,
        averageQualityScore: 90,
      },
      {
        date: "2026-12-20",
        totalReviews: 1,
        completedReviews: 0,
        failedReviews: 1,
        totalIssues: 0,
        averageQualityScore: null,
      },
      {
        date: "2026-12-21",
        totalReviews: 1,
        completedReviews: 1,
        failedReviews: 0,
        totalIssues: 3,
        averageQualityScore: 65,
      },
    ]);
    assert.equal(
      result.issuesBySeverity.find((s) => s.severity === "HIGH")?.count,
      2,
    );
    assert.equal(
      result.issuesBySeverity.find((s) => s.severity === "CRITICAL")?.count,
      0,
    );
    assert.equal(
      result.issuesByCategory.find((c) => c.category === "MAINTAINABILITY")?.count,
      4,
    );
    assert.deepEqual(result.repositoryStats, [
      {
        id: "repo_1",
        fullName: "acme/api",
        language: "TypeScript",
        totalReviews: 3,
        completedReviews: 3,
        totalIssues: 5,
        averageQualityScore: 81.7,
      },
      {
        id: "repo_2",
        fullName: "acme/web",
        language: "JavaScript",
        totalReviews: 1,
        completedReviews: 0,
        totalIssues: 0,
        averageQualityScore: null,
      },
    ]);
  });

  it("scopes analytics queries to the requested userId", async () => {
    const requestedUsers: string[] = [];
    const store: AnalyticsStore = {
      loadUserAnalytics: async (userId) => {
        requestedUsers.push(userId);
        return emptyRaw();
      },
    };

    await loadAnalyticsForUser("user_alpha", "30d", store);
    await loadAnalyticsForUser("user_beta", "all", store);

    assert.deepEqual(requestedUsers, ["user_alpha", "user_beta"]);
  });
});

describe("analytics HTTP route", () => {
  it("rejects unauthenticated requests to GET /api/analytics", async () => {
    const server = http.createServer(createApp());
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/analytics?range=30d`,
      );
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), {
        error: { message: "Authentication required", status: 401 },
      });
    } finally {
      server.close();
    }
  });
});
