import { Router } from "express";
import { env } from "../config/env.js";
import { createReviewProvider } from "../review/createReviewProvider.js";
import { runPullRequestReviewForUser } from "../review/prismaReviewStore.js";
import type { ReviewEngineResult } from "../review/runReview.js";
import type { AiReviewProvider } from "../review/types.js";
import {
  loadUserReviewPreferences,
  type ReviewPreferences,
} from "../settings/settings.js";
import {
  handleGithubWebhook,
  type PullRequestSyncEvent,
} from "../webhooks/handleGithubWebhook.js";
import {
  findReviewUserForRepository,
  prismaWebhookStore,
} from "../webhooks/prismaWebhookStore.js";
import { verifyGithubSignature } from "../webhooks/signature.js";

export async function dispatchWebhookReview(
  event: PullRequestSyncEvent,
  deps: {
    findUser: (repositoryId: string) => Promise<string | null>;
    loadPreferences?: (userId: string) => Promise<ReviewPreferences>;
    createProvider: () => AiReviewProvider;
    runReview: (
      userId: string,
      pullRequestId: string,
      provider: AiReviewProvider,
    ) => Promise<ReviewEngineResult>;
  } = {
    findUser: findReviewUserForRepository,
    loadPreferences: loadUserReviewPreferences,
    createProvider: createReviewProvider,
    runReview: runPullRequestReviewForUser,
  },
): Promise<void> {
  try {
    const userId = await deps.findUser(event.repositoryId);
    if (!userId) {
      console.warn(
        `Skipping automatic review for pull request ${event.pullRequestId}: no repository member with GitHub credentials`,
      );
      return;
    }

    if (deps.loadPreferences) {
      const preferences = await deps.loadPreferences(userId);
      if (!preferences.autoReviewOnWebhook) {
        console.info(
          `Skipping automatic review for pull request ${event.pullRequestId}: disabled in user preferences`,
        );
        return;
      }
    }

    const result = await deps.runReview(
      userId,
      event.pullRequestId,
      deps.createProvider(),
    );
    if (result.outcome === "failed") {
      console.error(
        `Automatic review failed for pull request ${event.pullRequestId} (review ${result.reviewId})`,
      );
    }
  } catch {
    console.error(
      `Automatic review dispatch failed for pull request ${event.pullRequestId}`,
    );
  }
}

export const githubWebhookRouter = Router();

githubWebhookRouter.post("/", async (req, res) => {
  if (!env.githubWebhookSecret) {
    res.status(503).json({
      error: { message: "GitHub webhooks are not configured", status: 503 },
    });
    return;
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body : null;
  if (!rawBody) {
    res.status(400).json({
      error: { message: "Expected a JSON body", status: 400 },
    });
    return;
  }

  if (
    !verifyGithubSignature(
      rawBody,
      req.get("x-hub-signature-256"),
      env.githubWebhookSecret,
    )
  ) {
    res.status(401).json({
      error: { message: "Invalid webhook signature", status: 401 },
    });
    return;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody.toString("utf8")) as unknown;
  } catch {
    payload = null;
  }

  try {
    let pendingSync: PullRequestSyncEvent | null = null;
    const result = await handleGithubWebhook(
      {
        event: req.get("x-github-event"),
        deliveryId: req.get("x-github-delivery"),
        payload,
      },
      prismaWebhookStore,
      {
        onPullRequestSync: (syncEvent) => {
          pendingSync = syncEvent;
        },
      },
    );
    res.status(result.httpStatus).json(result.body);

    if (pendingSync) {
      void dispatchWebhookReview(pendingSync);
    }
  } catch {
    console.error("GitHub webhook processing failed");
    res.status(500).json({
      error: { message: "Could not process webhook", status: 500 },
    });
  }
});
