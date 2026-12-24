import { Router, type Response } from "express";
import { GithubApiError, GithubCredentialError, loadGithubAccessToken } from "../auth/githubRepositories.js";
import {
  ApprovalNotFoundError,
  ApprovalValidationError,
  preparePublishApproval,
  verifyAndConsumePublishApproval,
} from "../agent/publishApproval.js";
import { agentRateLimit } from "../agent/rateLimit.js";
import {
  PullRequestResolveNotFoundError,
  PullRequestTargetError,
  resolvePullRequestForAgent,
} from "../agent/resolvePullRequest.js";
import { requireAgentAuth, requireAgentScope } from "../middleware/requireAgentAuth.js";
import { listChangedFilesForUser, PullRequestFilesNotFoundError } from "../pullRequests/files.js";
import { preprocessChangedFiles } from "../pullRequests/preprocessDiff.js";
import { isPullRequestId } from "../pullRequests/queries.js";
import { createReviewProvider } from "../review/createReviewProvider.js";
import {
  loadReviewForUser,
  runPullRequestReviewForUser,
} from "../review/prismaReviewStore.js";
import {
  loadChangedFilesForPublish,
  loadReviewWithFindingsForUser,
  markReviewPublished,
  PublishConflictError,
  PublishNotFoundError,
  publishReviewToGithub,
  PublishValidationError,
  submitGithubPullRequestReview,
  verifyPrHeadCommit,
} from "../review/publishReview.js";
import { triggerPullRequestReview } from "../review/reviewHttp.js";

export const agentRouter = Router();

// All agent routes strictly require an Agent Bearer token and per-token PostgreSQL rate limiting.
agentRouter.use(requireAgentAuth, agentRateLimit);

agentRouter.post(
  "/pull-requests/resolve",
  requireAgentScope("review"),
  async (req, res) => {
    const user = res.locals.user;
    if (!user) {
      sendAuthRequired(res);
      return;
    }

    try {
      const resolved = await resolvePullRequestForAgent(user.id, req.body);
      const includeFiles =
        typeof req.body === "object" &&
        req.body !== null &&
        (req.body as Record<string, unknown>).includeFiles === true;

      if (!includeFiles) {
        res.status(200).json(resolved);
        return;
      }

      const rawFiles = await listChangedFilesForUser(
        user.id,
        resolved.pullRequest.id,
      );
      const preprocessed = preprocessChangedFiles(rawFiles);
      res.status(200).json({ ...resolved, files: preprocessed.files });
    } catch (error) {
      if (error instanceof PullRequestTargetError) {
        res.status(400).json({ error: { message: error.message, status: 400 } });
        return;
      }
      if (
        error instanceof PullRequestResolveNotFoundError ||
        error instanceof PullRequestFilesNotFoundError
      ) {
        res.status(404).json({ error: { message: error.message, status: 404 } });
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
      console.error("Agent PR resolve failed");
      res.status(500).json({
        error: { message: "Could not resolve pull request", status: 500 },
      });
    }
  },
);

agentRouter.post(
  "/pull-requests/:id/review",
  requireAgentScope("review"),
  async (req, res) => {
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
        runPullRequestReviewForUser(
          userId,
          pullRequestId,
          createReviewProvider(),
        ),
      loadReview: loadReviewForUser,
    });
    res.status(response.httpStatus).json(response.body);
  },
);

agentRouter.post(
  "/pull-requests/:id/reviews/:reviewId/prepare-publish",
  requireAgentScope("publish"),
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

    const findingIds =
      typeof req.body === "object" && req.body !== null
        ? (req.body as Record<string, unknown>).findingIds
        : undefined;

    try {
      const approval = await preparePublishApproval({
        userId: user.id,
        pullRequestId: id,
        reviewId,
        findingIds,
      });
      res.status(201).json({ approval });
    } catch (error) {
      if (error instanceof ApprovalNotFoundError) {
        res.status(404).json({ error: { message: error.message, status: 404 } });
        return;
      }
      if (error instanceof ApprovalValidationError) {
        res.status(422).json({ error: { message: error.message, status: 422 } });
        return;
      }
      console.error("Agent publish approval preparation failed");
      res.status(500).json({
        error: { message: "Could not prepare publish approval", status: 500 },
      });
    }
  },
);

agentRouter.post(
  "/pull-requests/:id/reviews/:reviewId/publish",
  requireAgentScope("publish"),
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

    const body =
      typeof req.body === "object" && req.body !== null
        ? (req.body as Record<string, unknown>)
        : {};

    try {
      const review = await loadReviewWithFindingsForUser(
        user.id,
        id,
        reviewId,
      );
      if (!review) {
        res.status(404).json({
          error: { message: "Review not found", status: 404 },
        });
        return;
      }

      const approvedFindingIds = await verifyAndConsumePublishApproval({
        userId: user.id,
        pullRequestId: id,
        reviewId,
        commitSha: review.commitSha,
        approvalId: body.approvalId,
        confirmationCode: body.confirmationCode,
        requestedFindingIds: body.findingIds,
      });

      const result = await publishReviewToGithub({
        userId: user.id,
        pullRequestId: id,
        reviewId,
        findingIds: approvedFindingIds,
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
        res.status(404).json({ error: { message: error.message, status: 404 } });
        return;
      }
      if (error instanceof PublishConflictError) {
        res.status(409).json({ error: { message: error.message, status: 409 } });
        return;
      }
      if (
        error instanceof ApprovalValidationError ||
        error instanceof PublishValidationError
      ) {
        res.status(422).json({ error: { message: error.message, status: 422 } });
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
      console.error("Agent review publish failed");
      res.status(500).json({
        error: { message: "Could not publish review", status: 500 },
      });
    }
  },
);

function sendAuthRequired(res: Response): void {
  res.status(401).json({
    error: { message: "Agent authentication required", status: 401 },
  });
}
