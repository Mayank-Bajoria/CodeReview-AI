import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleGithubWebhook, type WebhookStore } from "./handleGithubWebhook.js";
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
});
