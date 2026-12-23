import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  connectedPullRequestByIdWhere,
  connectedPullRequestWhere,
  parsePullRequestListQuery,
} from "./queries.js";

describe("pull request list access", () => {
  it("always limits records to repositories connected to the user", () => {
    const where = connectedPullRequestWhere("user_1", {
      page: 1,
      pageSize: 20,
    });

    assert.deepEqual(where.repository.members, { some: { userId: "user_1" } });
    assert.equal("githubId" in where.repository, false);
  });

  it("adds state and repository filters without dropping the membership check", () => {
    const where = connectedPullRequestWhere("user_1", {
      page: 2,
      pageSize: 20,
      state: "open",
      repositoryGithubId: "1447018130",
      search: "sample",
    });

    assert.equal(where.state, "open");
    assert.equal(where.repository.githubId, "1447018130");
    assert.deepEqual(where.repository.members, { some: { userId: "user_1" } });
    assert.equal(where.OR?.length, 3);
  });

  it("includes merged pull requests when the closed filter is selected", () => {
    const where = connectedPullRequestWhere("user_1", {
      page: 1,
      pageSize: 20,
      state: "closed",
    });

    assert.deepEqual(where.state, { in: ["closed", "merged"] });
    assert.deepEqual(where.repository.members, { some: { userId: "user_1" } });
  });

  it("scopes a single pull request by id and membership", () => {
    assert.deepEqual(connectedPullRequestByIdWhere("user_1", "cm123abc"), {
      id: "cm123abc",
      repository: { members: { some: { userId: "user_1" } } },
    });
  });

  it("rejects filters that are not open, closed, or a repository id", () => {
    assert.deepEqual(parsePullRequestListQuery({ state: "merged" }), {
      error: "State must be open or closed",
    });
    assert.deepEqual(parsePullRequestListQuery({ repository: "not-a-github-id" }), {
      error: "Repository filter must be a GitHub repository id",
    });
    assert.deepEqual(parsePullRequestListQuery({ page: "0" }), {
      error: "Page and page size must be positive integers",
    });
  });

  it("uses the first page when pagination is omitted", () => {
    assert.deepEqual(parsePullRequestListQuery({}), {
      page: 1,
      pageSize: 20,
      state: undefined,
      repositoryGithubId: undefined,
      search: undefined,
    });
  });
});
