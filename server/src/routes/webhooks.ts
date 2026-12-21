import { Router } from "express";
import { env } from "../config/env.js";
import { handleGithubWebhook } from "../webhooks/handleGithubWebhook.js";
import { prismaWebhookStore } from "../webhooks/prismaWebhookStore.js";
import { verifyGithubSignature } from "../webhooks/signature.js";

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
    const result = await handleGithubWebhook(
      {
        event: req.get("x-github-event"),
        deliveryId: req.get("x-github-delivery"),
        payload,
      },
      prismaWebhookStore,
    );
    res.status(result.httpStatus).json(result.body);
  } catch {
    console.error("GitHub webhook processing failed");
    res.status(500).json({
      error: { message: "Could not process webhook", status: 500 },
    });
  }
});
