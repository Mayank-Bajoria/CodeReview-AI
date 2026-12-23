import { Router } from "express";
import type { Response } from "express";
import { GithubApiError, GithubCredentialError, loadGithubAccessToken } from "../auth/githubRepositories.js";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireClientOrigin } from "../middleware/requireClientOrigin.js";
import { createReviewProvider } from "../review/createReviewProvider.js";
import {
  listReviewsForUser,
  loadReviewForUser,
  runPullRequestReviewForUser,
} from "../review/prismaReviewStore.js";
import { listPullRequestReviews, triggerPullRequestReview } from "../review/reviewHttp.js";
import {
  listChangedFilesForUser,
  PullRequestFilesNotFoundError,
} from "../pullRequests/files.js";
import {
  connectedPullRequestByIdWhere,
  connectedPullRequestWhere,
  isPullRequestId,
  parsePullRequestListQuery,
} from "../pullRequests/queries.js";
import {
  publishReviewToGithub,
  loadReviewWithFindingsForUser,
  markReviewPublished,
  verifyPrHeadCommit,
  submitGithubPullRequestReview,
  loadChangedFilesForPublish,
  PublishNotFoundError,
  PublishConflictError,
  PublishValidationError,
} from "../review/publishReview.js";

export const pullRequestsRouter = Router();

const summarySelect = {
  id: true,
  number: true,
  title: true,
  authorLogin: true,
  headBranch: true,
  baseBranch: true,
  state: true,
  createdAt: true,
  repository: {
    select: {
      githubId: true,
      fullName: true,
    },
  },
} as const;

// GET /api/pull-requests/reviews — all completed reviews for the signed-in user,
// across every connected repository, newest first. Returns lightweight records
// (no findings array) so the History page loads quickly.
pullRequestsRouter.get("/reviews", requireAuth, async (req, res) => {
  const user = res.locals.user;
  if (!user) {
    sendAuthRequired(res);
    return;
  }

  // Parse optional ?page= query param (reuse the same positive-int helper via
  // a local inline parse so we avoid importing the full query parser).
  const rawPage = req.query.page;
  const pageParam = typeof rawPage === "string" && /^[1-9][0-9]*$/.test(rawPage)
    ? Number(rawPage)
    : 1;
  const pageSize = 20;
  const skip = (pageParam - 1) * pageSize;

  try {
    // Count total completed reviews for pagination
    const total = await prisma.review.count({
      where: {
        status: "COMPLETED",
        pullRequest: {
          repository: { members: { some: { userId: user.id } } },
        },
      },
    });

    const records = await prisma.review.findMany({
      where: {
        status: "COMPLETED",
        pullRequest: {
          repository: { members: { some: { userId: user.id } } },
        },
      },
      orderBy: { completedAt: "desc" },
      skip,
      take: pageSize,
      select: {
        id: true,
        status: true,
        commitSha: true,
        summary: true,
        qualityScore: true,
        riskLevel: true,
        issuesFound: true,
        completedAt: true,
        createdAt: true,
        pullRequest: {
          select: {
            id: true,
            number: true,
            title: true,
            repository: { select: { fullName: true } },
          },
        },
      },
    });

    res.status(200).json({
      reviews: records.map((r) => ({
        id: r.id,
        status: r.status,
        commitSha: r.commitSha,
        summary: r.summary,
        qualityScore: r.qualityScore,
        riskLevel: r.riskLevel,
        issuesFound: r.issuesFound,
        completedAt: r.completedAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
        pullRequestId: r.pullRequest.id,
        pullRequestNumber: r.pullRequest.number,
        pullRequestTitle: r.pullRequest.title,
        repositoryName: r.pullRequest.repository.fullName,
      })),
      page: pageParam,
      pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
    });
  } catch {
    console.error("Review history list failed");
    res.status(500).json({
      error: { message: "Could not load review history", status: 500 },
    });
  }
});

pullRequestsRouter.get("/", requireAuth, async (req, res) => {
  const user = res.locals.user;
  if (!user) {
    sendAuthRequired(res);
    return;
  }

  const parsed = parsePullRequestListQuery(req.query);
  if ("error" in parsed) {
    res.status(400).json({
      error: { message: parsed.error, status: 400 },
    });
    return;
  }

  try {
    const where = connectedPullRequestWhere(user.id, parsed);
    const [total, records, repositories] = await Promise.all([
      prisma.pullRequest.count({ where }),
      prisma.pullRequest.findMany({
        where,
        select: summarySelect,
        orderBy: { createdAt: "desc" },
        skip: (parsed.page - 1) * parsed.pageSize,
        take: parsed.pageSize,
      }),
      prisma.repository.findMany({
        where: { members: { some: { userId: user.id } } },
        select: { githubId: true, fullName: true },
        orderBy: { fullName: "asc" },
      }),
    ]);

    res.status(200).json({
      pullRequests: records.map(toSummary),
      repositories,
      page: parsed.page,
      pageSize: parsed.pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / parsed.pageSize),
    });
  } catch {
    console.error("Pull request list failed");
    res.status(500).json({
      error: { message: "Could not load pull requests", status: 500 },
    });
  }
});

pullRequestsRouter.get("/:id/files", requireAuth, async (req, res) => {
  const user = res.locals.user;
  if (!user) {
    sendAuthRequired(res);
    return;
  }

  const id = req.params.id;
  if (typeof id !== "string") {
    res.status(404).json({
      error: { message: "Pull request not found", status: 404 },
    });
    return;
  }

  try {
    const files = await listChangedFilesForUser(user.id, id);
    res.status(200).json({ files });
  } catch (error) {
    if (error instanceof PullRequestFilesNotFoundError) {
      res.status(404).json({
        error: { message: error.message, status: 404 },
      });
      return;
    }

    if (error instanceof GithubCredentialError || error instanceof GithubApiError) {
      res.status(error.status).json({
        error: { message: error.message, status: error.status },
      });
      return;
    }

    console.error("Pull request files failed");
    res.status(502).json({
      error: { message: "Could not load pull request files", status: 502 },
    });
  }
});

pullRequestsRouter.post("/:id/review", requireAuth, requireClientOrigin, async (req, res) => {
  const user = res.locals.user;
  if (!user) {
    sendAuthRequired(res);
    return;
  }

  const id = req.params.id;
  if (typeof id !== "string" || !isPullRequestId(id)) {
    res.status(404).json({
      error: { message: "Pull request not found", status: 404 },
    });
    return;
  }

  const response = await triggerPullRequestReview({
    userId: user.id,
    pullRequestId: id,
    runReview: (userId, pullRequestId) =>
      runPullRequestReviewForUser(userId, pullRequestId, createReviewProvider()),
    loadReview: loadReviewForUser,
  });
  res.status(response.httpStatus).json(response.body);
});

// POST /api/pull-requests/:id/reviews/:reviewId/publish
// Publishes a completed review's findings as inline comments on GitHub.
pullRequestsRouter.post(
  "/:id/reviews/:reviewId/publish",
  requireAuth,
  requireClientOrigin,
  async (req, res) => {
    const user = res.locals.user;
    if (!user) {
      sendAuthRequired(res);
      return;
    }

    const id = req.params.id;
    const reviewId = req.params.reviewId;
    if (
      typeof id !== "string" ||
      !isPullRequestId(id) ||
      typeof reviewId !== "string"
    ) {
      res.status(404).json({
        error: { message: "Review not found", status: 404 },
      });
      return;
    }

    try {
      const result = await publishReviewToGithub({
        userId: user.id,
        pullRequestId: id,
        reviewId,
        loadAccessToken: loadGithubAccessToken,
        loadReviewWithFindings: loadReviewWithFindingsForUser,
        loadChangedFiles: loadChangedFilesForPublish,
        verifyHeadCommit: verifyPrHeadCommit,
        submitGithubReview: submitGithubPullRequestReview,
        markPublished: markReviewPublished,
      });
      res.status(200).json({ publish: result });
    } catch (error) {
      if (error instanceof PublishNotFoundError) {
        res
          .status(404)
          .json({ error: { message: error.message, status: 404 } });
        return;
      }
      if (error instanceof PublishConflictError) {
        res
          .status(409)
          .json({ error: { message: error.message, status: 409 } });
        return;
      }
      if (error instanceof PublishValidationError) {
        res
          .status(422)
          .json({ error: { message: error.message, status: 422 } });
        return;
      }
      if (
        error instanceof GithubCredentialError ||
        error instanceof GithubApiError
      ) {
        res
          .status(error.status)
          .json({ error: { message: error.message, status: error.status } });
        return;
      }
      console.error("Review publish failed");
      res
        .status(500)
        .json({ error: { message: "Could not publish review", status: 500 } });
    }
  },
);

pullRequestsRouter.get("/:id/reviews", requireAuth, async (req, res) => {
  const user = res.locals.user;
  if (!user) {
    sendAuthRequired(res);
    return;
  }

  const id = req.params.id;
  if (typeof id !== "string" || !isPullRequestId(id)) {
    res.status(404).json({
      error: { message: "Pull request not found", status: 404 },
    });
    return;
  }

  const response = await listPullRequestReviews({
    userId: user.id,
    pullRequestId: id,
    listReviews: listReviewsForUser,
  });
  res.status(response.httpStatus).json(response.body);
});

pullRequestsRouter.get("/:id", requireAuth, async (req, res) => {
  const user = res.locals.user;
  if (!user) {
    sendAuthRequired(res);
    return;
  }

  const id = req.params.id;
  if (typeof id !== "string" || !isPullRequestId(id)) {
    res.status(404).json({
      error: { message: "Pull request not found", status: 404 },
    });
    return;
  }

  try {
    const record = await prisma.pullRequest.findFirst({
      where: connectedPullRequestByIdWhere(user.id, id),
      select: {
        ...summarySelect,
        description: true,
        htmlUrl: true,
        headSha: true,
      },
    });

    if (!record) {
      res.status(404).json({
        error: { message: "Pull request not found", status: 404 },
      });
      return;
    }

    res.status(200).json({
      pullRequest: {
        ...toSummary(record),
        description: record.description,
        htmlUrl: record.htmlUrl,
        headSha: record.headSha,
      },
    });
  } catch {
    console.error("Pull request lookup failed");
    res.status(500).json({
      error: { message: "Could not load pull request", status: 500 },
    });
  }
});

function toSummary(record: {
  id: string;
  number: number;
  title: string;
  authorLogin: string;
  headBranch: string;
  baseBranch: string;
  state: string;
  createdAt: Date;
  repository: { githubId: string; fullName: string };
}) {
  return {
    id: record.id,
    number: record.number,
    title: record.title,
    authorLogin: record.authorLogin,
    repositoryName: record.repository.fullName,
    repositoryGithubId: record.repository.githubId,
    headBranch: record.headBranch,
    baseBranch: record.baseBranch,
    state: record.state,
    createdAt: record.createdAt.toISOString(),
  };
}

function sendAuthRequired(res: Response): void {
  res.status(401).json({
    error: { message: "Authentication required", status: 401 },
  });
}
