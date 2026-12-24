import { randomBytes } from "node:crypto";
import { prisma } from "../db/prisma.js";
import { connectedPullRequestByIdWhere } from "../pullRequests/queries.js";

const APPROVAL_TTL_MS = 5 * 60 * 1000;

export class ApprovalNotFoundError extends Error {
  readonly status = 404;
  constructor(message = "Review not found") {
    super(message);
    this.name = "ApprovalNotFoundError";
  }
}

export class ApprovalValidationError extends Error {
  readonly status = 422;
  constructor(message: string) {
    super(message);
    this.name = "ApprovalValidationError";
  }
}

export type PreparedPublishApproval = {
  approvalId: string;
  confirmationCode: string;
  expiresAt: string;
  pullRequestId: string;
  reviewId: string;
  commitSha: string;
  findingIds: string[];
  findingCount: number;
};

export type PublishApprovalStore = {
  loadReviewForApproval(
    userId: string,
    pullRequestId: string,
    reviewId: string,
  ): Promise<{
    id: string;
    status: string;
    commitSha: string;
    githubReviewId: string | null;
    findings: { id: string }[];
  } | null>;
  createApproval(input: {
    userId: string;
    pullRequestId: string;
    reviewId: string;
    commitSha: string;
    findingIds: string[];
    confirmationCode: string;
    expiresAt: Date;
  }): Promise<{ id: string; expiresAt: Date }>;
  findApproval(
    approvalId: string,
    userId: string,
  ): Promise<{
    id: string;
    pullRequestId: string;
    reviewId: string;
    commitSha: string;
    findingIds: string[];
    confirmationCode: string;
    expiresAt: Date;
    consumedAt: Date | null;
  } | null>;
  consumeApproval(approvalId: string, userId: string, now: Date): Promise<boolean>;
};

export const prismaPublishApprovalStore: PublishApprovalStore = {
  async loadReviewForApproval(userId, pullRequestId, reviewId) {
    return prisma.review.findFirst({
      where: {
        id: reviewId,
        pullRequest: connectedPullRequestByIdWhere(userId, pullRequestId),
      },
      select: {
        id: true,
        status: true,
        commitSha: true,
        githubReviewId: true,
        findings: {
          orderBy: { createdAt: "asc" },
          select: { id: true },
        },
      },
    });
  },

  async createApproval(input) {
    return prisma.agentPublishApproval.create({
      data: input,
      select: { id: true, expiresAt: true },
    });
  },

  async findApproval(approvalId, userId) {
    return prisma.agentPublishApproval.findFirst({
      where: { id: approvalId, userId },
      select: {
        id: true,
        pullRequestId: true,
        reviewId: true,
        commitSha: true,
        findingIds: true,
        confirmationCode: true,
        expiresAt: true,
        consumedAt: true,
      },
    });
  },

  async consumeApproval(approvalId, userId, now) {
    const updated = await prisma.agentPublishApproval.updateMany({
      where: {
        id: approvalId,
        userId,
        consumedAt: null,
        expiresAt: { gt: now },
      },
      data: { consumedAt: now },
    });
    return updated.count === 1;
  },
};

function normalizeFindingIds(
  requestedIds: unknown,
  reviewFindingIds: string[],
): string[] {
  const validSet = new Set(reviewFindingIds);

  if (requestedIds === undefined) {
    if (reviewFindingIds.length === 0) {
      throw new ApprovalValidationError("Review has no findings to publish");
    }
    return [...reviewFindingIds].sort();
  }

  if (!Array.isArray(requestedIds) || requestedIds.length === 0) {
    throw new ApprovalValidationError(
      "findingIds must be a non-empty array of finding IDs",
    );
  }

  const deduped = new Set<string>();
  for (const id of requestedIds) {
    if (typeof id !== "string" || !validSet.has(id)) {
      throw new ApprovalValidationError(
        "One or more finding IDs do not belong to this review",
      );
    }
    deduped.add(id);
  }

  return Array.from(deduped).sort();
}

export async function preparePublishApproval(
  options: {
    userId: string;
    pullRequestId: string;
    reviewId: string;
    findingIds?: unknown;
    store?: PublishApprovalStore;
    now?: Date;
  },
): Promise<PreparedPublishApproval> {
  const store = options.store ?? prismaPublishApprovalStore;
  const now = options.now ?? new Date();

  const review = await store.loadReviewForApproval(
    options.userId,
    options.pullRequestId,
    options.reviewId,
  );
  if (!review) {
    throw new ApprovalNotFoundError();
  }
  if (review.status !== "COMPLETED") {
    throw new ApprovalValidationError(
      "Only completed reviews can be prepared for publishing",
    );
  }
  if (review.githubReviewId !== null) {
    throw new ApprovalValidationError("This review has already been published");
  }

  const approvedFindingIds = normalizeFindingIds(
    options.findingIds,
    review.findings.map((f) => f.id),
  );
  const confirmationCode = `CONFIRM-${randomBytes(4)
    .toString("hex")
    .toUpperCase()}`;
  const expiresAt = new Date(now.getTime() + APPROVAL_TTL_MS);

  const created = await store.createApproval({
    userId: options.userId,
    pullRequestId: options.pullRequestId,
    reviewId: options.reviewId,
    commitSha: review.commitSha,
    findingIds: approvedFindingIds,
    confirmationCode,
    expiresAt,
  });

  return {
    approvalId: created.id,
    confirmationCode,
    expiresAt: created.expiresAt.toISOString(),
    pullRequestId: options.pullRequestId,
    reviewId: options.reviewId,
    commitSha: review.commitSha,
    findingIds: approvedFindingIds,
    findingCount: approvedFindingIds.length,
  };
}

export async function verifyAndConsumePublishApproval(
  options: {
    userId: string;
    pullRequestId: string;
    reviewId: string;
    commitSha: string;
    approvalId: unknown;
    confirmationCode: unknown;
    requestedFindingIds?: unknown;
    store?: PublishApprovalStore;
    now?: Date;
  },
): Promise<string[]> {
  const store = options.store ?? prismaPublishApprovalStore;
  const now = options.now ?? new Date();

  if (
    typeof options.approvalId !== "string" ||
    options.approvalId.trim() === "" ||
    typeof options.confirmationCode !== "string" ||
    options.confirmationCode.trim() === ""
  ) {
    throw new ApprovalValidationError(
      "Human publish approval (approvalId and confirmationCode) is required",
    );
  }

  const approval = await store.findApproval(
    options.approvalId.trim(),
    options.userId,
  );
  if (
    !approval ||
    approval.consumedAt !== null ||
    approval.expiresAt <= now ||
    approval.pullRequestId !== options.pullRequestId ||
    approval.reviewId !== options.reviewId ||
    approval.commitSha !== options.commitSha ||
    approval.confirmationCode !== options.confirmationCode.trim()
  ) {
    throw new ApprovalValidationError(
      "Publish approval is invalid, expired, or does not match this PR commit",
    );
  }

  if (options.requestedFindingIds !== undefined) {
    if (!Array.isArray(options.requestedFindingIds)) {
      throw new ApprovalValidationError("findingIds must be an array");
    }
    const requestedSorted = Array.from(
      new Set(
        options.requestedFindingIds.filter(
          (id): id is string => typeof id === "string",
        ),
      ),
    ).sort();
    const approvedSorted = [...approval.findingIds].sort();
    if (
      requestedSorted.length !== options.requestedFindingIds.length ||
      requestedSorted.length !== approvedSorted.length ||
      requestedSorted.some((id, idx) => id !== approvedSorted[idx])
    ) {
      throw new ApprovalValidationError(
        "findingIds do not match the approved finding selection",
      );
    }
  }

  const consumed = await store.consumeApproval(approval.id, options.userId, now);
  if (!consumed) {
    throw new ApprovalValidationError(
      "Publish approval has already been used or expired",
    );
  }

  return approval.findingIds;
}
