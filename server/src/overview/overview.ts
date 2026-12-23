import { prisma } from "../db/prisma.js";
import type { ReviewStatus, RiskLevel } from "../generated/prisma/enums.js";

export type OverviewStats = {
  connectedRepositories: number;
  completedReviews: number;
  totalIssues: number;
  averageQualityScore: number | null;
};

export type OverviewRecentReview = {
  id: string;
  pullRequestId: string;
  pullRequestNumber: number;
  pullRequestTitle: string;
  authorLogin: string;
  repositoryName: string;
  status: ReviewStatus;
  issuesFound: number;
  qualityScore: number | null;
  riskLevel: RiskLevel | null;
  reviewedAt: string;
};

export type OverviewRepository = {
  id: string;
  githubId: string;
  fullName: string;
  language: string | null;
  updatedAt: string;
  openPullRequests: number;
  latestReviewStatus: ReviewStatus | null;
};

export type OverviewResponse = {
  stats: OverviewStats;
  recentReviews: OverviewRecentReview[];
  repositories: OverviewRepository[];
};

export type OverviewRawData = {
  connectedRepositories: number;
  completedReviews: number;
  totalIssues: number | null;
  averageQualityScore: number | null;
  recentReviews: {
    id: string;
    status: ReviewStatus;
    issuesFound: number;
    qualityScore: number | null;
    riskLevel: RiskLevel | null;
    completedAt: Date | null;
    createdAt: Date;
    pullRequest: {
      id: string;
      number: number;
      title: string;
      authorLogin: string;
      repository: {
        fullName: string;
      };
    };
  }[];
  repositories: {
    id: string;
    githubId: string;
    fullName: string;
    language: string | null;
    updatedAt: Date;
    openPullRequests: number;
    latestReviewStatus: ReviewStatus | null;
  }[];
};

export type OverviewStore = {
  loadUserOverview(userId: string): Promise<OverviewRawData>;
};

export function formatOverviewResponse(raw: OverviewRawData): OverviewResponse {
  const roundedAverage =
    raw.averageQualityScore !== null
      ? Math.round(raw.averageQualityScore * 10) / 10
      : null;

  return {
    stats: {
      connectedRepositories: raw.connectedRepositories,
      completedReviews: raw.completedReviews,
      totalIssues: raw.totalIssues ?? 0,
      averageQualityScore: roundedAverage,
    },
    recentReviews: raw.recentReviews.map((review) => ({
      id: review.id,
      pullRequestId: review.pullRequest.id,
      pullRequestNumber: review.pullRequest.number,
      pullRequestTitle: review.pullRequest.title,
      authorLogin: review.pullRequest.authorLogin,
      repositoryName: review.pullRequest.repository.fullName,
      status: review.status,
      issuesFound: review.issuesFound,
      qualityScore: review.qualityScore,
      riskLevel: review.riskLevel,
      reviewedAt: (review.completedAt ?? review.createdAt).toISOString(),
    })),
    repositories: raw.repositories.map((repo) => ({
      id: repo.id,
      githubId: repo.githubId,
      fullName: repo.fullName,
      language: repo.language,
      updatedAt: repo.updatedAt.toISOString(),
      openPullRequests: repo.openPullRequests,
      latestReviewStatus: repo.latestReviewStatus,
    })),
  };
}

export const prismaOverviewStore: OverviewStore = {
  async loadUserOverview(userId: string): Promise<OverviewRawData> {
    const memberFilter = { members: { some: { userId } } };

    const [connectedRepositories, reviewAggregate, recentReviews, repositories] =
      await Promise.all([
        prisma.repository.count({
          where: memberFilter,
        }),
        prisma.review.aggregate({
          where: {
            status: "COMPLETED",
            pullRequest: { repository: memberFilter },
          },
          _count: { _all: true },
          _sum: { issuesFound: true },
          _avg: { qualityScore: true },
        }),
        prisma.review.findMany({
          where: {
            pullRequest: { repository: memberFilter },
          },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: {
            id: true,
            status: true,
            issuesFound: true,
            qualityScore: true,
            riskLevel: true,
            completedAt: true,
            createdAt: true,
            pullRequest: {
              select: {
                id: true,
                number: true,
                title: true,
                authorLogin: true,
                repository: {
                  select: {
                    fullName: true,
                  },
                },
              },
            },
          },
        }),
        prisma.repository.findMany({
          where: memberFilter,
          orderBy: { updatedAt: "desc" },
          take: 8,
          select: {
            id: true,
            githubId: true,
            fullName: true,
            language: true,
            updatedAt: true,
            _count: {
              select: {
                pullRequests: {
                  where: { state: "open" },
                },
              },
            },
            pullRequests: {
              where: {
                reviews: { some: {} },
              },
              orderBy: { updatedAt: "desc" },
              take: 1,
              select: {
                reviews: {
                  orderBy: { createdAt: "desc" },
                  take: 1,
                  select: { status: true },
                },
              },
            },
          },
        }),
      ]);

    return {
      connectedRepositories,
      completedReviews: reviewAggregate._count._all,
      totalIssues: reviewAggregate._sum.issuesFound,
      averageQualityScore: reviewAggregate._avg.qualityScore,
      recentReviews,
      repositories: repositories.map((repo) => ({
        id: repo.id,
        githubId: repo.githubId,
        fullName: repo.fullName,
        language: repo.language,
        updatedAt: repo.updatedAt,
        openPullRequests: repo._count.pullRequests,
        latestReviewStatus: repo.pullRequests[0]?.reviews[0]?.status ?? null,
      })),
    };
  },
};

export async function loadOverviewForUser(
  userId: string,
  store: OverviewStore = prismaOverviewStore,
): Promise<OverviewResponse> {
  const raw = await store.loadUserOverview(userId);
  return formatOverviewResponse(raw);
}
