import "dotenv/config";
import assert from "node:assert/strict";
import http from "node:http";
import { describe, it } from "node:test";
import { GithubApiError, GithubCredentialError } from "../auth/githubRepositories.js";
import { createApp } from "../app.js";
import {
  RepositoryNotFoundError,
  syncRepositoryPullRequests,
  type SyncedPullRequest,
} from "./sync.js";

const token = "github-token-should-not-leak";
const repositoryGithubId = "1447018130";
const headSha = "0123456789abcdef0123456789abcdef01234567";
const firstPage =
  "https://api.github.com/repos/acme/app/pulls?state=all&per_page=100&page=1";

function githubPull(overrides: Record<string, unknown> = {}) {
  return {
    id: 1001,
    number: 7,
    title: "Sample pull request",
    body: "Explain the change",
    state: "open",
    merged_at: null,
    html_url: "https://github.com/acme/app/pull/7",
    user: { login: "octocat" },
    head: { ref: "feature", sha: headSha },
    base: { ref: "main" },
    ...overrides,
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), { status, headers });
}

function memorySync() {
  const records = new Map<string, SyncedPullRequest>();
  let tokenLoads = 0;
  let saves = 0;

  return {
    records,
    tokenLoads: () => tokenLoads,
    saves: () => saves,
    async findRepository(userId: string) {
      assert.equal(userId, "user_member");
      return { id: "repo_1", owner: "acme", name: "app" };
    },
    async loadToken(userId: string) {
      assert.equal(userId, "user_member");
      tokenLoads += 1;
      return token;
    },
    async save(repositoryId: string, pullRequests: SyncedPullRequest[]) {
      saves += 1;
      let created = 0;
      let updated = 0;
      for (const pullRequest of pullRequests) {
        const key = `${repositoryId}:${pullRequest.githubId}`;
        if (records.has(key)) {
          updated += 1;
        } else {
          created += 1;
        }
        records.set(key, pullRequest);
      }
      return { created, updated };
    },
  };
}

describe("repository pull request sync", () => {
  it("saves open, closed, and merged pull requests", async () => {
    const memory = memorySync();
    const counts = await syncRepositoryPullRequests({
      userId: "user_member",
      repositoryGithubId,
      findRepository: memory.findRepository,
      loadToken: memory.loadToken,
      save: memory.save,
      fetchImpl: async (input, init) => {
        assert.equal(String(input), firstPage);
        assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${token}`);
        return jsonResponse([
          githubPull(),
          githubPull({
            id: 1002,
            number: 8,
            state: "closed",
            merged_at: null,
            title: "Closed pull request",
            html_url: "https://github.com/acme/app/pull/8",
          }),
          githubPull({
            id: 1003,
            number: 9,
            state: "closed",
            merged_at: "2026-11-06T16:00:00Z",
            title: "Merged pull request",
            html_url: "https://github.com/acme/app/pull/9",
          }),
        ]);
      },
    });

    assert.deepEqual(counts, { fetched: 3, created: 3, updated: 0 });
    assert.equal(memory.records.get("repo_1:1001")?.state, "open");
    assert.equal(memory.records.get("repo_1:1001")?.authorLogin, "octocat");
    assert.equal(memory.records.get("repo_1:1001")?.headBranch, "feature");
    assert.equal(memory.records.get("repo_1:1001")?.baseBranch, "main");
    assert.equal(memory.records.get("repo_1:1001")?.headSha, headSha);
    assert.equal(memory.records.get("repo_1:1001")?.description, "Explain the change");
    assert.equal(memory.records.get("repo_1:1002")?.state, "closed");
    assert.equal(memory.records.get("repo_1:1003")?.state, "merged");
  });

  it("follows every GitHub page", async () => {
    const memory = memorySync();
    const urls: string[] = [];
    const counts = await syncRepositoryPullRequests({
      userId: "user_member",
      repositoryGithubId,
      findRepository: memory.findRepository,
      loadToken: memory.loadToken,
      save: memory.save,
      fetchImpl: async (input) => {
        const url = String(input);
        urls.push(url);
        if (url === firstPage) {
          return jsonResponse([githubPull()], 200, {
            link: `<https://api.github.com/repos/acme/app/pulls?state=all&per_page=100&page=2>; rel="next"`,
          });
        }
        return jsonResponse([
          githubPull({
            id: 1002,
            number: 8,
            title: "Second page",
            html_url: "https://github.com/acme/app/pull/8",
          }),
        ]);
      },
    });

    assert.deepEqual(urls, [
      firstPage,
      "https://api.github.com/repos/acme/app/pulls?state=all&per_page=100&page=2",
    ]);
    assert.deepEqual(counts, { fetched: 2, created: 2, updated: 0 });
  });

  it("updates an existing pull request without creating another record", async () => {
    const memory = memorySync();
    memory.records.set("repo_1:9000", {
      ...githubPull({ id: 9000, number: 3 }),
      githubId: "9000",
      description: "Kept because GitHub did not return it",
      authorLogin: "octocat",
      headBranch: "old",
      baseBranch: "main",
      headSha,
      state: "open",
      htmlUrl: "https://github.com/acme/app/pull/3",
      title: "Absent from this response",
    });
    const fetchImpl = async () =>
      jsonResponse([
        githubPull({ title: "Updated title", body: null }),
      ]);

    const first = await syncRepositoryPullRequests({
      userId: "user_member",
      repositoryGithubId,
      findRepository: memory.findRepository,
      loadToken: memory.loadToken,
      save: memory.save,
      fetchImpl,
    });
    const second = await syncRepositoryPullRequests({
      userId: "user_member",
      repositoryGithubId,
      findRepository: memory.findRepository,
      loadToken: memory.loadToken,
      save: memory.save,
      fetchImpl,
    });

    assert.deepEqual(first, { fetched: 1, created: 1, updated: 0 });
    assert.deepEqual(second, { fetched: 1, created: 0, updated: 1 });
    assert.equal(memory.records.size, 2);
    assert.equal(memory.records.get("repo_1:1001")?.title, "Updated title");
    assert.equal(memory.records.get("repo_1:1001")?.description, null);
    assert.equal(
      memory.records.get("repo_1:9000")?.title,
      "Absent from this response",
    );
  });

  it("does not call GitHub when the repository is not connected to the user", async () => {
    let fetched = false;
    let tokenLoads = 0;

    await assert.rejects(
      () =>
        syncRepositoryPullRequests({
          userId: "user_other",
          repositoryGithubId,
          findRepository: async (userId) => {
            assert.equal(userId, "user_other");
            return null;
          },
          loadToken: async () => {
            tokenLoads += 1;
            return token;
          },
          save: async () => {
            throw new Error("pull requests should not be saved");
          },
          fetchImpl: async () => {
            fetched = true;
            return jsonResponse([]);
          },
        }),
      (error: unknown) => error instanceof RepositoryNotFoundError,
    );

    assert.equal(fetched, false);
    assert.equal(tokenLoads, 0);
  });

  it("reports an expired GitHub token without saving pull requests", async () => {
    const memory = memorySync();
    await assert.rejects(
      () =>
        syncRepositoryPullRequests({
          userId: "user_member",
          repositoryGithubId,
          findRepository: memory.findRepository,
          loadToken: memory.loadToken,
          save: memory.save,
          fetchImpl: async () => jsonResponse({ message: token }, 401),
        }),
      (error: unknown) =>
        error instanceof GithubCredentialError &&
        error.message === "GitHub access expired. Sign in again." &&
        error.message.includes(token) === false,
    );

    assert.equal(memory.saves(), 0);
  });

  it("reports a GitHub rate limit without saving pull requests", async () => {
    const memory = memorySync();
    await assert.rejects(
      () =>
        syncRepositoryPullRequests({
          userId: "user_member",
          repositoryGithubId,
          findRepository: memory.findRepository,
          loadToken: memory.loadToken,
          save: memory.save,
          fetchImpl: async () =>
            jsonResponse({}, 403, { "x-ratelimit-remaining": "0" }),
        }),
      (error: unknown) =>
        error instanceof GithubApiError &&
        error.status === 429 &&
        error.message === "GitHub rate limit reached. Try again shortly.",
    );

    assert.equal(memory.saves(), 0);
  });

  it("reports a GitHub API failure without saving pull requests", async () => {
    const memory = memorySync();
    await assert.rejects(
      () =>
        syncRepositoryPullRequests({
          userId: "user_member",
          repositoryGithubId,
          findRepository: memory.findRepository,
          loadToken: memory.loadToken,
          save: memory.save,
          fetchImpl: async () => jsonResponse({ token }, 500),
        }),
      (error: unknown) =>
        error instanceof GithubApiError &&
        error.status === 502 &&
        error.message === "Could not sync pull requests" &&
        error.message.includes(token) === false,
    );

    assert.equal(memory.saves(), 0);
  });
});

describe("repository pull request sync route", () => {
  it("rejects an unauthenticated sync request", async () => {
    const server = http.createServer(createApp());
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/repositories/${repositoryGithubId}/sync-pull-requests`,
        { method: "POST" },
      );

      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), {
        error: { message: "Authentication required", status: 401 },
      });
    } finally {
      server.close();
    }
  });
});
