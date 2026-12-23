import { Prisma } from "../generated/prisma/client.js";
import { prisma } from "../db/prisma.js";
import { connectedPullRequestByIdWhere } from "../pullRequests/queries.js";
import { listChangedFilesForUser } from "../pullRequests/files.js";
import { mockAiReviewProvider } from "./mockProvider.js";
import { loadUserReviewPreferences } from "../settings/settings.js";
import { runPullRequestReview } from "./runReview.js";
import type { ReviewEngineResult, ReviewStore } from "./runReview.js";
import type { AiReviewProvider } from "./types.js";

const retryReset = {
  status: "PROCESSING" as const,
  failureMessage: null,
  completedAt: null,
  summary: null,
  qualityScore: null,
  riskLevel: null,
};

export const prismaReviewStore: ReviewStore = {
  async claim(pullRequestId, commitSha) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const existing = await prisma.review.findUnique({
        where: { pullRequestId_commitSha: { pullRequestId, commitSha } },
        select: { id: true, status: true },
      });

      if (!existing) {
        try {
          const created = await prisma.review.create({
            data: { pullRequestId, commitSha, status: "PENDING" },
            select: { id: true },
          });
          return { outcome: "run", id: created.id, resumed: false };
        } catch (error) {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2002"
          ) {
            continue;
          }
          throw error;
        }
      }

      if (existing.status !== "FAILED") {
        return { outcome: "existing", id: existing.id };
      }

      const claimed = await prisma.review.updateMany({
        where: { id: existing.id, status: "FAILED" },
        data: retryReset,
      });
      if (claimed.count === 1) {
        return { outcome: "run", id: existing.id, resumed: true };
      }
    }

    const current = await prisma.review.findUnique({
      where: { pullRequestId_commitSha: { pullRequestId, commitSha } },
      select: { id: true },
    });
    if (!current) {
      throw new Error("Could not claim review");
    }
    return { outcome: "existing", id: current.id };
  },

  async markProcessing(reviewId) {
    await prisma.review.update({
      where: { id: reviewId },
      data: { status: "PROCESSING" },
    });
  },

  async complete(reviewId, review) {
    await prisma.$transaction(async (tx) => {
      await tx.reviewFinding.deleteMany({ where: { reviewId } });
      await tx.review.update({
        where: { id: reviewId },
        data: {
          status: "COMPLETED",
          summary: review.summary,
          qualityScore: review.qualityScore,
          riskLevel: review.riskLevel,
          issuesFound: review.findings.length,
          failureMessage: null,
          completedAt: new Date(),
        },
      });

      if (review.findings.length > 0) {
        await tx.reviewFinding.createMany({
          data: review.findings.map((finding) => ({
            reviewId,
            category: finding.category,
            severity: finding.severity,
            title: finding.title,
            description: finding.description,
            filePath: finding.filePath,
            startLine: finding.startLine,
            endLine: finding.endLine,
            codeSnippet: finding.codeSnippet,
            suggestedFix: finding.suggestedFix,
            confidenceScore: finding.confidenceScore,
            status: "OPEN" as const,
          })),
        });
      }
    });
  },

  async fail(reviewId, message) {
    await prisma.review.update({
      where: { id: reviewId },
      data: {
        status: "FAILED",
        failureMessage: message.slice(0, 500),
        completedAt: new Date(),
      },
    });
  },
};

const reviewSelect = {
  id: true,
  status: true,
  commitSha: true,
  summary: true,
  qualityScore: true,
  riskLevel: true,
  issuesFound: true,
  failureMessage: true,
  completedAt: true,
  createdAt: true,
  githubReviewId: true,
  publishedAt: true,
  findings: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      category: true,
      severity: true,
      title: true,
      description: true,
      filePath: true,
      startLine: true,
      endLine: true,
      codeSnippet: true,
      suggestedFix: true,
      confidenceScore: true,
      status: true,
    },
  },
} as const;

export type StoredReviewRecord = {
  id: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  commitSha: string;
  summary: string | null;
  qualityScore: number | null;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" | null;
  issuesFound: number;
  failureMessage: string | null;
  completedAt: string | null;
  createdAt: string;
  githubReviewId: string | null;
  publishedAt: string | null;
  findings: {
    id: string;
    category: string;
    severity: string;
    title: string;
    description: string;
    filePath: string;
    startLine: number;
    endLine: number;
    codeSnippet: string | null;
    suggestedFix: string | null;
    confidenceScore: number;
    status: string;
  }[];
};

export async function loadReviewForUser(
  userId: string,
  pullRequestId: string,
  reviewId: string,
): Promise<StoredReviewRecord | null> {
  const review = await prisma.review.findFirst({
    where: {
      id: reviewId,
      pullRequest: connectedPullRequestByIdWhere(userId, pullRequestId),
    },
    select: reviewSelect,
  });

  return review ? toStoredReview(review) : null;
}

export async function listReviewsForUser(
  userId: string,
  pullRequestId: string,
): Promise<StoredReviewRecord[] | null> {
  const pullRequest = await prisma.pullRequest.findFirst({
    where: connectedPullRequestByIdWhere(userId, pullRequestId),
    select: { id: true },
  });

  if (!pullRequest) {
    return null;
  }

  const reviews = await prisma.review.findMany({
    where: { pullRequestId: pullRequest.id },
    orderBy: { createdAt: "desc" },
    select: reviewSelect,
  });

  return reviews.map(toStoredReview);
}

function toStoredReview(review: {
  id: string;
  status: StoredReviewRecord["status"];
  commitSha: string;
  summary: string | null;
  qualityScore: number | null;
  riskLevel: StoredReviewRecord["riskLevel"];
  issuesFound: number;
  failureMessage: string | null;
  completedAt: Date | null;
  createdAt: Date;
  githubReviewId: string | null;
  publishedAt: Date | null;
  findings: StoredReviewRecord["findings"];
}): StoredReviewRecord {
  return {
    ...review,
    completedAt: review.completedAt?.toISOString() ?? null,
    createdAt: review.createdAt.toISOString(),
    publishedAt: review.publishedAt?.toISOString() ?? null,
  };
}

export async function runPullRequestReviewForUser(
  userId: string,
  pullRequestId: string,
  provider: AiReviewProvider = mockAiReviewProvider,
): Promise<ReviewEngineResult> {
  return runPullRequestReview({
    userId,
    pullRequestId,
    provider,
    store: prismaReviewStore,
    findPullRequest: async (currentUserId, id) =>
      prisma.pullRequest.findFirst({
        where: connectedPullRequestByIdWhere(currentUserId, id),
        select: { id: true, headSha: true, repositoryId: true },
      }),
    loadChangedFiles: listChangedFilesForUser,
    loadEnabledRules: async (currentUserId, repositoryId) =>
      prisma.customRule.findMany({
        where: {
          userId: currentUserId,
          enabled: true,
          ...(repositoryId
            ? { OR: [{ repositoryId: null }, { repositoryId }] }
            : { repositoryId: null }),
        },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          description: true,
          pattern: true,
          filePattern: true,
          category: true,
          severity: true,
          suggestedFix: true,
          enabled: true,
        },
      }),
    loadPreferences: loadUserReviewPreferences,
  });
}

