import { prisma } from "../db/prisma.js";
import type {
  FindingCategory,
  FindingSeverity,
  ReviewStatus,
} from "../generated/prisma/enums.js";

export type AnalyticsRange = "7d" | "30d" | "90d" | "all";

const RANGE_DAYS: Record<Exclude<AnalyticsRange, "all">, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
};

const SEVERITY_ORDER: FindingSeverity[] = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
];

const CATEGORY_ORDER: FindingCategory[] = [
  "SECURITY",
  "BUG",
  "PERFORMANCE",
  "MAINTAINABILITY",
  "TESTING",
];

export type AnalyticsSummary = {
  totalReviews: number;
  completedReviews: number;
  failedReviews: number;
  totalIssues: number;
  averageQualityScore: number | null;
};

export type AnalyticsTrendPoint = {
  date: string;
  totalReviews: number;
  completedReviews: number;
  failedReviews: number;
  totalIssues: number;
  averageQualityScore: number | null;
};

export type SeverityBreakdown = {
  severity: FindingSeverity;
  count: number;
};

export type CategoryBreakdown = {
  category: FindingCategory;
  count: number;
};

export type RepositoryAnalytics = {
  id: string;
  fullName: string;
  language: string | null;
  totalReviews: number;
  completedReviews: number;
  totalIssues: number;
  averageQualityScore: number | null;
};

export type AnalyticsResponse = {
  range: AnalyticsRange;
  summary: AnalyticsSummary;
  trends: AnalyticsTrendPoint[];
  issuesBySeverity: SeverityBreakdown[];
  issuesByCategory: CategoryBreakdown[];
  repositoryStats: RepositoryAnalytics[];
};

export type AnalyticsRawData = {
  reviews: {
    id: string;
    status: ReviewStatus;
    qualityScore: number | null;
    issuesFound: number;
    completedAt: Date | null;
    createdAt: Date;
    repositoryId: string;
    repositoryFullName: string;
  }[];
  severityCounts: { severity: FindingSeverity; count: number }[];
  categoryCounts: { category: FindingCategory; count: number }[];
  repositories: {
    id: string;
    fullName: string;
    language: string | null;
  }[];
};

export type AnalyticsStore = {
  loadUserAnalytics(
    userId: string,
    since: Date | null,
  ): Promise<AnalyticsRawData>;
};

export function parseAnalyticsRange(
  value: unknown,
): AnalyticsRange | { error: string } {
  if (value === undefined || value === "") {
    return "30d";
  }
  if (value === "7d" || value === "30d" || value === "90d" || value === "all") {
    return value;
  }
  return { error: "Range must be one of 7d, 30d, 90d, or all" };
}

export function rangeSinceDate(
  range: AnalyticsRange,
  now: Date = new Date(),
): Date | null {
  if (range === "all") {
    return null;
  }
  const days = RANGE_DAYS[range];
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatAnalyticsResponse(
  raw: AnalyticsRawData,
  range: AnalyticsRange,
): AnalyticsResponse {
  let completedReviews = 0;
  let failedReviews = 0;
  let totalIssues = 0;
  let scoreSum = 0;
  let scoreCount = 0;

  const dailyBuckets = new Map<
    string,
    {
      totalReviews: number;
      completedReviews: number;
      failedReviews: number;
      totalIssues: number;
      scoreSum: number;
      scoreCount: number;
    }
  >();

  const repoBuckets = new Map<
    string,
    {
      id: string;
      fullName: string;
      language: string | null;
      totalReviews: number;
      completedReviews: number;
      totalIssues: number;
      scoreSum: number;
      scoreCount: number;
    }
  >();

  for (const repo of raw.repositories) {
    repoBuckets.set(repo.id, {
      id: repo.id,
      fullName: repo.fullName,
      language: repo.language,
      totalReviews: 0,
      completedReviews: 0,
      totalIssues: 0,
      scoreSum: 0,
      scoreCount: 0,
    });
  }

  for (const review of raw.reviews) {
    const isCompleted = review.status === "COMPLETED";
    const isFailed = review.status === "FAILED";

    if (isCompleted) {
      completedReviews += 1;
      totalIssues += review.issuesFound;
      if (review.qualityScore !== null) {
        scoreSum += review.qualityScore;
        scoreCount += 1;
      }
    } else if (isFailed) {
      failedReviews += 1;
    }

    const dayKey = (review.completedAt ?? review.createdAt)
      .toISOString()
      .slice(0, 10);
    const day = dailyBuckets.get(dayKey) ?? {
      totalReviews: 0,
      completedReviews: 0,
      failedReviews: 0,
      totalIssues: 0,
      scoreSum: 0,
      scoreCount: 0,
    };
    day.totalReviews += 1;
    if (isCompleted) {
      day.completedReviews += 1;
      day.totalIssues += review.issuesFound;
      if (review.qualityScore !== null) {
        day.scoreSum += review.qualityScore;
        day.scoreCount += 1;
      }
    } else if (isFailed) {
      day.failedReviews += 1;
    }
    dailyBuckets.set(dayKey, day);

    const repo = repoBuckets.get(review.repositoryId) ?? {
      id: review.repositoryId,
      fullName: review.repositoryFullName,
      language: null,
      totalReviews: 0,
      completedReviews: 0,
      totalIssues: 0,
      scoreSum: 0,
      scoreCount: 0,
    };
    repo.totalReviews += 1;
    if (isCompleted) {
      repo.completedReviews += 1;
      repo.totalIssues += review.issuesFound;
      if (review.qualityScore !== null) {
        repo.scoreSum += review.qualityScore;
        repo.scoreCount += 1;
      }
    }
    repoBuckets.set(review.repositoryId, repo);
  }

  const trends: AnalyticsTrendPoint[] = Array.from(dailyBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, bucket]) => ({
      date,
      totalReviews: bucket.totalReviews,
      completedReviews: bucket.completedReviews,
      failedReviews: bucket.failedReviews,
      totalIssues: bucket.totalIssues,
      averageQualityScore:
        bucket.scoreCount > 0
          ? roundOneDecimal(bucket.scoreSum / bucket.scoreCount)
          : null,
    }));

  const severityMap = new Map(
    raw.severityCounts.map((item) => [item.severity, item.count]),
  );
  const issuesBySeverity: SeverityBreakdown[] = SEVERITY_ORDER.map(
    (severity) => ({
      severity,
      count: severityMap.get(severity) ?? 0,
    }),
  );

  const categoryMap = new Map(
    raw.categoryCounts.map((item) => [item.category, item.count]),
  );
  const issuesByCategory: CategoryBreakdown[] = CATEGORY_ORDER.map(
    (category) => ({
      category,
      count: categoryMap.get(category) ?? 0,
    }),
  );

  const repositoryStats: RepositoryAnalytics[] = Array.from(repoBuckets.values())
    .sort(
      (a, b) =>
        b.totalReviews - a.totalReviews || a.fullName.localeCompare(b.fullName),
    )
    .map((repo) => ({
      id: repo.id,
      fullName: repo.fullName,
      language: repo.language,
      totalReviews: repo.totalReviews,
      completedReviews: repo.completedReviews,
      totalIssues: repo.totalIssues,
      averageQualityScore:
        repo.scoreCount > 0
          ? roundOneDecimal(repo.scoreSum / repo.scoreCount)
          : null,
    }));

  return {
    range,
    summary: {
      totalReviews: raw.reviews.length,
      completedReviews,
      failedReviews,
      totalIssues,
      averageQualityScore:
        scoreCount > 0 ? roundOneDecimal(scoreSum / scoreCount) : null,
    },
    trends,
    issuesBySeverity,
    issuesByCategory,
    repositoryStats,
  };
}

export const prismaAnalyticsStore: AnalyticsStore = {
  async loadUserAnalytics(
    userId: string,
    since: Date | null,
  ): Promise<AnalyticsRawData> {
    const memberFilter = { members: { some: { userId } } };
    const dateFilter = since ? { createdAt: { gte: since } } : {};

    const [reviews, severityGroups, categoryGroups, repositories] =
      await Promise.all([
        prisma.review.findMany({
          where: {
            pullRequest: { repository: memberFilter },
            ...dateFilter,
          },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            status: true,
            qualityScore: true,
            issuesFound: true,
            completedAt: true,
            createdAt: true,
            pullRequest: {
              select: {
                repository: {
                  select: {
                    id: true,
                    fullName: true,
                  },
                },
              },
            },
          },
        }),
        prisma.reviewFinding.groupBy({
          by: ["severity"],
          where: {
            review: {
              status: "COMPLETED",
              pullRequest: { repository: memberFilter },
              ...dateFilter,
            },
          },
          _count: { _all: true },
        }),
        prisma.reviewFinding.groupBy({
          by: ["category"],
          where: {
            review: {
              status: "COMPLETED",
              pullRequest: { repository: memberFilter },
              ...dateFilter,
            },
          },
          _count: { _all: true },
        }),
        prisma.repository.findMany({
          where: memberFilter,
          orderBy: { fullName: "asc" },
          select: {
            id: true,
            fullName: true,
            language: true,
          },
        }),
      ]);

    return {
      reviews: reviews.map((r) => ({
        id: r.id,
        status: r.status,
        qualityScore: r.qualityScore,
        issuesFound: r.issuesFound,
        completedAt: r.completedAt,
        createdAt: r.createdAt,
        repositoryId: r.pullRequest.repository.id,
        repositoryFullName: r.pullRequest.repository.fullName,
      })),
      severityCounts: severityGroups.map((g) => ({
        severity: g.severity,
        count: g._count._all,
      })),
      categoryCounts: categoryGroups.map((g) => ({
        category: g.category,
        count: g._count._all,
      })),
      repositories,
    };
  },
};

export async function loadAnalyticsForUser(
  userId: string,
  range: AnalyticsRange,
  store: AnalyticsStore = prismaAnalyticsStore,
  now: Date = new Date(),
): Promise<AnalyticsResponse> {
  const since = rangeSinceDate(range, now);
  const raw = await store.loadUserAnalytics(userId, since);
  return formatAnalyticsResponse(raw, range);
}
