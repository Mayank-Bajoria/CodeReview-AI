import "dotenv/config";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dispatchWebhookReview } from "../routes/webhooks.js";
import { mockAiReviewProvider } from "../review/mockProvider.js";
import {
  handleGithubWebhook,
  type PullRequestSyncEvent,
  type WebhookStore,
} from "./handleGithubWebhook.js";
import type { PullRequestSnapshot } from "./pullRequestEvent.js";

const deliveryId = "11111111-2222-4333-8444-555555555555";

function pullRequestPayload(action: string) {
  return {
    action,
    repository: { id: 42 },
    pull_request: {
      id: 9001,
      number: 7,
      title: "Add webhook handling",
      body: "Store the pull request.",
      state: action === "closed" ? "closed" : "open",
      html_url: "https://github.com/example/sample/pull/7",
      user: { login: "octocat" },
      head: {
        ref: "feature",
        sha: "0123456789abcdef0123456789abcdef01234567",
      },
      base: { ref: "main" },
    },
  };
}

function memoryStore() {
  const deliveries = new Set<string>();
  const saved: PullRequestSnapshot[] = [];
  let pullRequestSaves = 0;

  const store: WebhookStore = {
    async findDelivery(id) {
      return deliveries.has(id);
    },
    async saveDelivery(id) {
      if (deliveries.has(id)) {
        return "duplicate";
      }
      deliveries.add(id);
      return "saved";
    },
    async findConnectedRepository(githubId) {
      return githubId === "42" ? { id: "repo_1" } : null;
    },
    async savePullRequest(_repositoryId, pullRequest) {
      pullRequestSaves += 1;
      saved.push(pullRequest);
      return `pr_${pullRequestSaves}`;
    },
  };

  return { store, saved, deliveryCount: () => deliveries.size, pullRequestSaves: () => pullRequestSaves };
}

describe("GitHub webhook deliveries", () => {
  it("stores a pull request from a connected repository once", async () => {
    const memory = memoryStore();
    const first = await handleGithubWebhook(
      {
        event: "pull_request",
        deliveryId,
        payload: pullRequestPayload("opened"),
      },
      memory.store,
    );
    const second = await handleGithubWebhook(
      {
        event: "pull_request",
        deliveryId,
        payload: pullRequestPayload("opened"),
      },
      memory.store,
    );

    assert.deepEqual(first, { httpStatus: 202, body: { status: "accepted" } });
    assert.deepEqual(second, { httpStatus: 202, body: { status: "duplicate" } });
    assert.equal(memory.pullRequestSaves(), 1);
    assert.equal(memory.deliveryCount(), 1);
    assert.equal(memory.saved[0]?.headSha, "0123456789abcdef0123456789abcdef01234567");
    assert.equal(memory.saved[0]?.headBranch, "feature");
    assert.equal(memory.saved[0]?.baseBranch, "main");
  });

  it("ignores an unknown repository without storing a pull request", async () => {
    const memory = memoryStore();
    const payload = pullRequestPayload("opened");
    payload.repository.id = 99;

    const result = await handleGithubWebhook(
      { event: "pull_request", deliveryId: "delivery-unknown-repo", payload },
      memory.store,
    );

    assert.deepEqual(result, {
      httpStatus: 202,
      body: { status: "ignored", reason: "unknown_repository" },
    });
    assert.equal(memory.pullRequestSaves(), 0);
    assert.equal(memory.deliveryCount(), 1);
  });

  it("ignores unsupported events and still records the delivery", async () => {
    const memory = memoryStore();
    const result = await handleGithubWebhook(
      {
        event: "push",
        deliveryId: "delivery-push",
        payload: { ref: "refs/heads/main" },
      },
      memory.store,
    );

    assert.deepEqual(result, {
      httpStatus: 202,
      body: { status: "ignored", reason: "unsupported_event" },
    });
    assert.equal(memory.deliveryCount(), 1);
  });

  it("triggers review dispatch once for a new open PR and skips duplicate deliveries", async () => {
    const memory = memoryStore();
    const dispatched: PullRequestSyncEvent[] = [];

    const first = await handleGithubWebhook(
      {
        event: "pull_request",
        deliveryId: "delivery-open-1",
        payload: pullRequestPayload("opened"),
      },
      memory.store,
      { onPullRequestSync: (event) => { dispatched.push(event); } },
    );
    const duplicate = await handleGithubWebhook(
      {
        event: "pull_request",
        deliveryId: "delivery-open-1",
        payload: pullRequestPayload("opened"),
      },
      memory.store,
      { onPullRequestSync: (event) => { dispatched.push(event); } },
    );

    assert.deepEqual(first, { httpStatus: 202, body: { status: "accepted" } });
    assert.deepEqual(duplicate, { httpStatus: 202, body: { status: "duplicate" } });
    assert.deepEqual(dispatched, [
      {
        repositoryId: "repo_1",
        pullRequestId: "pr_1",
        action: "opened",
        headSha: "0123456789abcdef0123456789abcdef01234567",
      },
    ]);
  });

  it("triggers review dispatch for reopened and synchronize open PRs", async () => {
    const memory = memoryStore();
    const dispatched: PullRequestSyncEvent[] = [];

    await handleGithubWebhook(
      {
        event: "pull_request",
        deliveryId: "delivery-reopen",
        payload: pullRequestPayload("reopened"),
      },
      memory.store,
      { onPullRequestSync: (event) => { dispatched.push(event); } },
    );
    await handleGithubWebhook(
      {
        event: "pull_request",
        deliveryId: "delivery-sync",
        payload: pullRequestPayload("synchronize"),
      },
      memory.store,
      { onPullRequestSync: (event) => { dispatched.push(event); } },
    );

    assert.equal(dispatched.length, 2);
    assert.equal(dispatched[0]?.action, "reopened");
    assert.equal(dispatched[1]?.action, "synchronize");
  });

  it("does not trigger review dispatch for closed PRs", async () => {
    const memory = memoryStore();
    const dispatched: PullRequestSyncEvent[] = [];

    const result = await handleGithubWebhook(
      {
        event: "pull_request",
        deliveryId: "delivery-closed",
        payload: pullRequestPayload("closed"),
      },
      memory.store,
      { onPullRequestSync: (event) => { dispatched.push(event); } },
    );

    assert.deepEqual(result, { httpStatus: 202, body: { status: "accepted" } });
    assert.equal(dispatched.length, 0);
  });

  it("handles missing repository credentials and background review failures safely", async () => {
    const syncEvent: PullRequestSyncEvent = {
      repositoryId: "repo_1",
      pullRequestId: "pr_1",
      action: "opened",
      headSha: "0123456789abcdef0123456789abcdef01234567",
    };

    let reviewCalled = false;
    await dispatchWebhookReview(syncEvent, {
      findUser: async () => null,
      createProvider: () => mockAiReviewProvider,
      runReview: async () => {
        reviewCalled = true;
        return { outcome: "completed", reviewId: "rev_1" };
      },
    });
    assert.equal(reviewCalled, false);

    const loggedErrors: string[] = [];
    const originalError = console.error;
    const secret = "ghp_abcdefghijklmnopqrstuvwxyz123456";
    console.error = (...args: unknown[]) => {
      loggedErrors.push(args.map(String).join(" "));
    };

    try {
      await dispatchWebhookReview(syncEvent, {
        findUser: async () => "user_1",
        createProvider: () => mockAiReviewProvider,
        runReview: async () => {
          throw new Error(`Unexpected failure with ${secret}`);
        },
      });
    } finally {
      console.error = originalError;
    }

    assert.equal(loggedErrors.length, 1);
    assert.equal(loggedErrors.some((line) => line.includes(secret)), false);
  });
});
