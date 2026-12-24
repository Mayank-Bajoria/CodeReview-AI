import { githubHeaders } from "../auth/github.js";
import {
  connectGithubRepositoryForUser,
  GithubApiError,
  loadGithubAccessToken,
  readGithubBody,
} from "../auth/githubRepositories.js";
import { prisma } from "../db/prisma.js";
import {
  loadReviewForUser,
  type StoredReviewRecord,
} from "../review/prismaReviewStore.js";

const GITHUB_API_ORIGIN = "https://api.github.com";
const OWNER_REPO_SEGMENT = /^[A-Za-z0-9._-]+$/;
const PR_PATHNAME =
  /^\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/pull\/([1-9][0-9]*)\/?$/;
const SHA_PATTERN = /^[0-9a-f]{40}$/i;

export class PullRequestTargetError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "PullRequestTargetError";
  }
}

export class PullRequestResolveNotFoundError extends Error {
  readonly status = 404;
  constructor(message: string) {
    super(message);
    this.name = "PullRequestResolveNotFoundError";
  }
}

export type ParsedPullRequestTarget = {
  owner: string;
  repo: string;
  number: number;
};

function isValidSegment(segment: string): boolean {
  return (
    segment !== "." &&
    segment !== ".." &&
    OWNER_REPO_SEGMENT.test(segment) &&
    segment.length <= 100
  );
}

/**
 * Strictly validates either a GitHub PR URL (`https://github.com/owner/repo/pull/123`)
 * or explicit `{ owner, repo, number }` inputs. Rejects `.` / `..`, arbitrary hosts,
 * ports, credentials, query strings, hashes, and unexpected path segments.
 */
export function parsePullRequestTarget(body: unknown): ParsedPullRequestTarget {
  if (typeof body !== "object" || body === null) {
    throw new PullRequestTargetError("Request body must be a JSON object");
  }
  const record = body as Record<string, unknown>;

  if ("prUrl" in record && record.prUrl !== undefined) {
    if (typeof record.prUrl !== "string") {
      throw new PullRequestTargetError("prUrl must be a string");
    }
    const rawUrl = record.prUrl.trim();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new PullRequestTargetError("prUrl must be a valid GitHub PR URL");
    }

    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "github.com" ||
      parsed.port !== "" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      throw new PullRequestTargetError(
        "prUrl must be a clean https://github.com/<owner>/<repo>/pull/<number> URL",
      );
    }

    const match = PR_PATHNAME.exec(parsed.pathname);
    if (!match) {
      throw new PullRequestTargetError(
        "prUrl pathname must match /<owner>/<repo>/pull/<number>",
      );
    }

    const [, owner, repo, numStr] = match;
    const number = Number(numStr);
    if (
      !isValidSegment(owner) ||
      !isValidSegment(repo) ||
      !Number.isSafeInteger(number) ||
      number <= 0
    ) {
      throw new PullRequestTargetError("Invalid GitHub PR owner, repo, or number");
    }

    return { owner, repo, number };
  }

  const owner = typeof record.owner === "string" ? record.owner.trim() : "";
  const repo = typeof record.repo === "string" ? record.repo.trim() : "";
  const number = record.number;

  if (!isValidSegment(owner) || !isValidSegment(repo)) {
    throw new PullRequestTargetError("Valid repository owner and name are required");
  }

  if (
    typeof number !== "number" ||
    !Number.isSafeInteger(number) ||
    number <= 0
  ) {
    throw new PullRequestTargetError("Valid pull request number is required");
  }

  return { owner, repo, number };
}

export type ResolvedPullRequestResponse = {
  pullRequest: {
    id: string;
    number: number;
    title: string;
    authorLogin: string;
    repositoryName: string;
    headBranch: string;
    baseBranch: string;
    state: string;
    htmlUrl: string;
    headSha: string;
  };
  existingReview: StoredReviewRecord | null;
};

type FetchLike = typeof fetch;

export async function resolvePullRequestForAgent(
  userId: string,
  body: unknown,
  deps: {
    loadToken?: (userId: string) => Promise<string>;
    fetchImpl?: FetchLike;
  } = {},
): Promise<ResolvedPullRequestResponse> {
  const target = parsePullRequestTarget(body);
  const accessToken = await (deps.loadToken ?? loadGithubAccessToken)(userId);
  const fetchImpl = deps.fetchImpl ?? fetch;

  let repository = await prisma.repository.findFirst({
    where: {
      owner: { equals: target.owner, mode: "insensitive" },
      name: { equals: target.repo, mode: "insensitive" },
      members: { some: { userId } },
    },
    select: { id: true, owner: true, name: true, fullName: true },
  });

  if (!repository) {
    const repoUrl = `${GITHUB_API_ORIGIN}/repos/${encodeURIComponent(
      target.owner,
    )}/${encodeURIComponent(target.repo)}`;
    const repoRes = await fetchImpl(repoUrl, {
      headers: githubHeaders(accessToken),
    });
    if (repoRes.status === 404) {
      throw new PullRequestResolveNotFoundError("Repository not found on GitHub");
    }
    const repoBody = await readGithubBody(
      repoRes,
      "Could not verify repository on GitHub",
    );
    if (!repoRes.ok || typeof repoBody !== "object" || repoBody === null) {
      throw new GithubApiError(502, "Could not verify repository on GitHub");
    }
    const repoId = (repoBody as Record<string, unknown>).id;
    if (typeof repoId !== "number" || !Number.isSafeInteger(repoId) || repoId <= 0) {
      throw new GithubApiError(502, "GitHub returned an invalid repository");
    }
    await connectGithubRepositoryForUser(userId, repoId);
    repository = await prisma.repository.findUniqueOrThrow({
      where: { githubId: String(repoId) },
      select: { id: true, owner: true, name: true, fullName: true },
    });
  }

  const prUrl = `${GITHUB_API_ORIGIN}/repos/${encodeURIComponent(
    repository.owner,
  )}/${encodeURIComponent(repository.name)}/pulls/${target.number}`;
  const prRes = await fetchImpl(prUrl, {
    headers: githubHeaders(accessToken),
  });
  if (prRes.status === 404) {
    throw new PullRequestResolveNotFoundError("Pull request not found on GitHub");
  }
  const prBody = await readGithubBody(
    prRes,
    "Could not load pull request from GitHub",
  );
  if (!prRes.ok || typeof prBody !== "object" || prBody === null) {
    throw new GithubApiError(502, "Could not load pull request from GitHub");
  }

  const pr = prBody as Record<string, unknown>;
  const head = pr.head as Record<string, unknown> | undefined;
  const base = pr.base as Record<string, unknown> | undefined;
  const user = pr.user as Record<string, unknown> | undefined;

  if (
    typeof pr.id !== "number" ||
    typeof pr.number !== "number" ||
    typeof pr.title !== "string" ||
    typeof pr.html_url !== "string" ||
    !head ||
    typeof head.ref !== "string" ||
    typeof head.sha !== "string" ||
    !SHA_PATTERN.test(head.sha) ||
    !base ||
    typeof base.ref !== "string" ||
    !user ||
    typeof user.login !== "string"
  ) {
    throw new GithubApiError(
      502,
      "GitHub returned an unexpected pull request payload",
    );
  }

  const state =
    pr.merged_at !== null && pr.merged_at !== undefined
      ? "merged"
      : pr.state === "closed"
        ? "closed"
        : "open";

  const upserted = await prisma.pullRequest.upsert({
    where: { githubId: String(pr.id) },
    create: {
      githubId: String(pr.id),
      number: pr.number,
      title: pr.title,
      description: typeof pr.body === "string" ? pr.body : null,
      authorLogin: user.login,
      headBranch: head.ref,
      baseBranch: base.ref,
      state,
      htmlUrl: pr.html_url,
      headSha: head.sha,
      repositoryId: repository.id,
    },
    update: {
      number: pr.number,
      title: pr.title,
      description: typeof pr.body === "string" ? pr.body : null,
      authorLogin: user.login,
      headBranch: head.ref,
      baseBranch: base.ref,
      state,
      htmlUrl: pr.html_url,
      headSha: head.sha,
    },
    select: {
      id: true,
      number: true,
      title: true,
      authorLogin: true,
      headBranch: true,
      baseBranch: true,
      state: true,
      htmlUrl: true,
      headSha: true,
    },
  });

  const existing = await prisma.review.findUnique({
    where: {
      pullRequestId_commitSha: {
        pullRequestId: upserted.id,
        commitSha: upserted.headSha,
      },
    },
    select: { id: true },
  });

  const existingReview = existing
    ? await loadReviewForUser(userId, upserted.id, existing.id)
    : null;

  return {
    pullRequest: {
      ...upserted,
      repositoryName: repository.fullName,
    },
    existingReview,
  };
}
