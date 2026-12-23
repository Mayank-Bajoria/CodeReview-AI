import "dotenv/config";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GithubApiError, GithubCredentialError } from "../auth/githubRepositories.js";
import {
  listChangedFiles,
  PullRequestFilesNotFoundError,
  type ConnectedPullRequestRef,
} from "./files.js";

const pullRequestId = "cm123abc456def";
const token = "github-token-should-not-leak";
const pullRequest: ConnectedPullRequestRef = {
  number: 7,
  owner: "acme",
  name: "app",
};

function file(filename: string, extra: Record<string, unknown> = {}) {
  return {
    filename,
    status: "modified",
    additions: 2,
    deletions: 1,
    changes: 3,
    blob_url: `https://github.com/acme/app/blob/${filename}`,
    raw_url: `https://github.com/acme/app/raw/${filename}`,
    ...extra,
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), { status, headers });
}

describe("pull request changed files", () => {
  it("does not call GitHub when the pull request is not connected to the user", async () => {
    let fetched = false;
    let tokenLoads = 0;

    await assert.rejects(
      () =>
        listChangedFiles({
          userId: "user_other",
          pullRequestId,
          findPullRequest: async (userId) => {
            assert.equal(userId, "user_other");
            return null;
          },
          loadToken: async () => {
            tokenLoads += 1;
            return token;
          },
          fetchImpl: async () => {
            fetched = true;
            return jsonResponse([]);
          },
        }),
      (error: unknown) => error instanceof PullRequestFilesNotFoundError,
    );

    assert.equal(fetched, false);
    assert.equal(tokenLoads, 0);
  });

  it("uses only the authenticated user's membership lookup", async () => {
    const seen: string[] = [];
    const files = await listChangedFiles({
      userId: "user_member",
      pullRequestId,
      findPullRequest: async (userId) => {
        seen.push(userId);
        return userId === "user_member" ? pullRequest : null;
      },
      loadToken: async (userId) => {
        assert.equal(userId, "user_member");
        return token;
      },
      fetchImpl: async () => jsonResponse([file("src/app.ts", { patch: "@@ patch" })]),
    });

    assert.deepEqual(seen, ["user_member"]);
    assert.equal(files[0]?.filename, "src/app.ts");
    assert.equal(JSON.stringify(files).includes(token), false);
  });

  it("returns changed-file fields and leaves a missing patch empty", async () => {
    const files = await listChangedFiles({
      userId: "user_member",
      pullRequestId,
      findPullRequest: async () => pullRequest,
      loadToken: async () => token,
      fetchImpl: async (_url, init) => {
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("authorization"), `Bearer ${token}`);
        return jsonResponse([
          file("src/renamed.ts", {
            status: "renamed",
            previous_filename: "src/old.ts",
            patch: "@@ -1 +1 @@",
          }),
          file("assets/logo.png", { status: "added", additions: 0, deletions: 0, changes: 0 }),
        ]);
      },
    });

    assert.equal(files[0]?.previousFilename, "src/old.ts");
    assert.equal(files[0]?.patch, "@@ -1 +1 @@");
    assert.equal(files[0]?.blobUrl, "https://github.com/acme/app/blob/src/renamed.ts");
    assert.equal(files[1]?.patch, null);
    assert.equal(files[1]?.previousFilename, null);
    assert.equal(files[1]?.rawUrl, "https://github.com/acme/app/raw/assets/logo.png");
  });

  it("follows every GitHub page", async () => {
    const urls: string[] = [];
    const files = await listChangedFiles({
      userId: "user_member",
      pullRequestId,
      findPullRequest: async () => pullRequest,
      loadToken: async () => token,
      fetchImpl: async (url) => {
        const href = String(url);
        urls.push(href);
        if (!href.includes("page=2")) {
          return jsonResponse([file("first.ts")], 200, {
            link: '<https://api.github.com/repos/acme/app/pulls/7/files?page=2>; rel="next"',
          });
        }
        return jsonResponse([file("second.ts")]);
      },
    });

    assert.deepEqual(
      files.map((item) => item.filename),
      ["first.ts", "second.ts"],
    );
    assert.equal(urls.length, 2);
    assert.match(urls[0] ?? "", /\/repos\/acme\/app\/pulls\/7\/files\?per_page=100$/);
  });

  it("fails instead of returning a partial file list", async () => {
    await assert.rejects(
      () =>
        listChangedFiles({
          userId: "user_member",
          pullRequestId,
          findPullRequest: async () => pullRequest,
          loadToken: async () => token,
          maxPages: 1,
          fetchImpl: async () =>
            jsonResponse([file("only-page.ts")], 200, {
              link: '<https://api.github.com/repos/acme/app/pulls/7/files?page=2>; rel="next"',
            }),
        }),
      (error: unknown) =>
        error instanceof GithubApiError &&
        error.status === 502 &&
        error.message.includes("too many changed files"),
    );
  });

  it("maps invalid credentials, rate limits, and other GitHub errors", async () => {
    const cases = [
      {
        response: jsonResponse({ message: token }, 401),
        expected: GithubCredentialError,
        status: 401,
      },
      {
        response: jsonResponse({}, 403, { "x-ratelimit-remaining": "0" }),
        expected: GithubApiError,
        status: 429,
      },
      {
        response: jsonResponse({}, 404),
        expected: GithubApiError,
        status: 404,
      },
      {
        response: jsonResponse({ token }, 500),
        expected: GithubApiError,
        status: 502,
      },
    ];

    for (const testCase of cases) {
      await assert.rejects(
        () =>
          listChangedFiles({
            userId: "user_member",
            pullRequestId,
            findPullRequest: async () => pullRequest,
            loadToken: async () => token,
            fetchImpl: async () => testCase.response,
          }),
        (error: unknown) => {
          assert.equal(error instanceof testCase.expected, true);
          assert.equal((error as { status?: number }).status, testCase.status);
          assert.equal(String((error as Error).message).includes(token), false);
          return true;
        },
      );
    }
  });
});
