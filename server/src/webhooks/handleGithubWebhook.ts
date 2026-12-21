import type { PullRequestSnapshot } from "./pullRequestEvent.js";
import { parseGithubEvent } from "./pullRequestEvent.js";

export type WebhookStore = {
  findDelivery(id: string): Promise<boolean>;
  saveDelivery(
    id: string,
    event: string,
    action: string | null,
  ): Promise<"saved" | "duplicate">;
  findConnectedRepository(githubId: string): Promise<{ id: string } | null>;
  savePullRequest(
    repositoryId: string,
    pullRequest: PullRequestSnapshot,
  ): Promise<void>;
};

export type WebhookResult =
  | { httpStatus: 202; body: { status: "accepted" } }
  | { httpStatus: 202; body: { status: "duplicate" } }
  | {
      httpStatus: 202;
      body: {
        status: "ignored";
        reason: "unsupported_event" | "unknown_repository" | "invalid_payload";
      };
    }
  | {
      httpStatus: 400;
      body: { error: { message: string; status: 400 } };
    };

const DELIVERY_ID = /^[A-Za-z0-9-]{1,128}$/;

export async function handleGithubWebhook(
  input: {
    event: string | undefined;
    deliveryId: string | undefined;
    payload: unknown;
  },
  store: WebhookStore,
): Promise<WebhookResult> {
  const deliveryId = input.deliveryId?.trim() ?? "";

  if (!DELIVERY_ID.test(deliveryId)) {
    return {
      httpStatus: 400,
      body: {
        error: { message: "A webhook delivery id is required", status: 400 },
      },
    };
  }

  if (await store.findDelivery(deliveryId)) {
    return { httpStatus: 202, body: { status: "duplicate" } };
  }

  const event = (input.event ?? "").slice(0, 100);
  const parsed = parseGithubEvent(input.event, input.payload);

  if (parsed.kind === "pull_request") {
    const repository = await store.findConnectedRepository(
      parsed.pullRequest.repositoryGithubId,
    );

    if (!repository) {
      return finish(
        await store.saveDelivery(deliveryId, event, parsed.action),
        { httpStatus: 202, body: { status: "ignored", reason: "unknown_repository" } },
      );
    }

    await store.savePullRequest(repository.id, parsed.pullRequest);
    return finish(await store.saveDelivery(deliveryId, event, parsed.action), {
      httpStatus: 202,
      body: { status: "accepted" },
    });
  }

  return finish(await store.saveDelivery(deliveryId, event, null), {
    httpStatus: 202,
    body: { status: "ignored", reason: parsed.reason },
  });
}

function finish(
  saved: "saved" | "duplicate",
  result: WebhookResult,
): WebhookResult {
  if (saved === "duplicate") {
    return { httpStatus: 202, body: { status: "duplicate" } };
  }

  return result;
}
