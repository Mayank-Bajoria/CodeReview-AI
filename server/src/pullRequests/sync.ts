import { githubHeaders } from "../auth/github.js";
import {
  GithubApiError,
  loadGithubAccessToken,
  nextPageUrl,
  readGithubBody,
} from "../auth/githubRepositories.js";
import { prisma } from "../db/prisma.js";

const PULLS_PER_PAGE = 100;
const MAX_PULL_PAGES = 100;
const GITHUB_API_ORIGIN = "https://api.github.com";
const SHA_PATTERN = /^[0-9a-f]{40}$/i;

export class RepositoryNotFoundError extends Error {
  readonly status = 404;

  constructor() {
    super("Repository not found");
    this.name = "RepositoryNotFoundError";
  }
}

export type SyncedPullRequest = {
  githubId: string;
  number: number;
  title: string;
  description: string | null;
  authorLogin: string;
  headBranch: string;
  baseBranch: string;
  headSha: string;
  state: "open" | "closed" | "merged";
  htmlUrl: string;
};

export type PullRequestSyncCounts = {
  fetched: number;
  created: number;
  updated: number;
};

type ConnectedRepository = {
  id: string;
  owner: string;
  name: string;
};

type FetchLike = typeof fetch;

export async function syncRepositoryPullRequestsForUser(
  userId: string,
  repositoryGithubId: string,
): Promise<PullRequestSyncCounts> {
  return syncRepositoryPullRequests({
    userId,
    repositoryGithubId,
    findRepository: findConnectedRepository,
    loadToken: loadGithubAccessToken,
    save: saveSyncedPullRequests,
  });
}

export async function syncRepositoryPullRequests(options: {
  userId: string;
  repositoryGithubId: string;
  findRepository: (
    userId: string,
    repositoryGithubId: string,
  ) => Promise<ConnectedRepository | null>;
  loadToken: (userId: string) => Promise<string>;
  save: (
    repositoryId: string,
    pullRequests: SyncedPullRequest[],
  ) => Promise<Pick<PullRequestSyncCounts, "created" | "updated">>;
  fetchImpl?: FetchLike;
}): Promise<PullRequestSyncCounts> {
  const repository = await options.findRepository(
    options.userId,
    options.repositoryGithubId,
  );
  if (!repository) {
    throw new RepositoryNotFoundError();
  }

  const accessToken = await options.loadToken(options.userId);
  const { fetched, pullRequests } = await fetchPullRequests(
    accessToken,
    repository,
    options.fetchImpl ?? fetch,
  );
  const saved = await options.save(repository.id, pullRequests);
  return { fetched, ...saved };
}

async function findConnectedRepository(
  userId: string,
  repositoryGithubId: string,
): Promise<ConnectedRepository | null> {
  return prisma.repository.findFirst({
    where: {
      githubId: repositoryGithubId,
      members: { some: { userId } },
    },
    select: { id: true, owner: true, name: true },
  });
}

async function saveSyncedPullRequests(
  repositoryId: string,
  pullRequests: SyncedPullRequest[],
): Promise<Pick<PullRequestSyncCounts, "created" | "updated">> {
  if (pullRequests.length === 0) {
    return { created: 0, updated: 0 };
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.pullRequest.findMany({
      where: { githubId: { in: pullRequests.map((pullRequest) => pullRequest.githubId) } },
      select: { githubId: true },
    });
    const existingIds = new Set(existing.map((pullRequest) => pullRequest.githubId));
    let created = 0;
    let updated = 0;

    for (const pullRequest of pullRequests) {
      const data = {
        githubId: pullRequest.githubId,
        number: pullRequest.number,
        title: pullRequest.title,
        description: pullRequest.description,
        authorLogin: pullRequest.authorLogin,
        headBranch: pullRequest.headBranch,
        baseBranch: pullRequest.baseBranch,
        state: pullRequest.state,
        htmlUrl: pullRequest.htmlUrl,
        headSha: pullRequest.headSha,
      };

      if (existingIds.has(pullRequest.githubId)) {
        updated += 1;
      } else {
        created += 1;
        existingIds.add(pullRequest.githubId);
      }

      await tx.pullRequest.upsert({
        where: { githubId: pullRequest.githubId },
        create: { ...data, repositoryId },
        update: { ...data, repositoryId },
      });
    }

    return { created, updated };
  });
}

async function fetchPullRequests(
  accessToken: string,
  repository: ConnectedRepository,
  fetchImpl: FetchLike,
): Promise<{ fetched: number; pullRequests: SyncedPullRequest[] }> {
  const pullRequests: SyncedPullRequest[] = [];
  const seenUrls = new Set<string>();
  let url: string | null = pullsUrl(repository);

  while (url) {
    if (seenUrls.has(url) || seenUrls.size >= MAX_PULL_PAGES) {
      throw new GithubApiError(502, "Could not sync pull requests");
    }
    seenUrls.add(url);

    const response = await fetchImpl(url, { headers: githubHeaders(accessToken) });
    if (response.status === 404) {
      throw new GithubApiError(404, "GitHub could not find that repository.");
    }

    const body = await readGithubBody(response, "Could not sync pull requests");
    if (!Array.isArray(body)) {
      throw new GithubApiError(502, "Could not sync pull requests");
    }

    for (const item of body) {
      pullRequests.push(toSyncedPullRequest(item));
    }

    url = nextGithubPage(response.headers.get("link"));
  }

  return { fetched: pullRequests.length, pullRequests: dedupePullRequests(pullRequests) };
}

function pullsUrl(repository: ConnectedRepository): string {
  const owner = encodeURIComponent(repository.owner);
  const name = encodeURIComponent(repository.name);
  return `${GITHUB_API_ORIGIN}/repos/${owner}/${name}/pulls?state=all&per_page=${PULLS_PER_PAGE}&page=1`;
}

function nextGithubPage(link: string | null): string | null {
  const next = nextPageUrl(link);
  if (!next) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(next);
  } catch {
    throw new GithubApiError(502, "Could not sync pull requests");
  }

  if (url.origin !== GITHUB_API_ORIGIN) {
    throw new GithubApiError(502, "Could not sync pull requests");
  }

  return url.toString();
}

function toSyncedPullRequest(value: unknown): SyncedPullRequest {
  if (!isRecord(value)) {
    throw new GithubApiError(502, "Could not sync pull requests");
  }

  const user = isRecord(value.user) ? value.user : null;
  const head = isRecord(value.head) ? value.head : null;
  const base = isRecord(value.base) ? value.base : null;
  const githubId = positiveInteger(value.id);
  const number = positiveInteger(value.number);
  const state = pullRequestState(value);

  if (
    githubId === null ||
    number === null ||
    state === null ||
    typeof value.title !== "string" ||
    value.title.trim() === "" ||
    !user ||
    typeof user.login !== "string" ||
    user.login.trim() === "" ||
    !head ||
    typeof head.ref !== "string" ||
    head.ref.trim() === "" ||
    typeof head.sha !== "string" ||
    !SHA_PATTERN.test(head.sha) ||
    !base ||
    typeof base.ref !== "string" ||
    base.ref.trim() === "" ||
    typeof value.html_url !== "string" ||
    !value.html_url.startsWith("https://")
  ) {
    throw new GithubApiError(502, "Could not sync pull requests");
  }

  return {
    githubId: String(githubId),
    number,
    title: value.title,
    description: typeof value.body === "string" ? value.body : null,
    authorLogin: user.login,
    headBranch: head.ref,
    baseBranch: base.ref,
    headSha: head.sha,
    state,
    htmlUrl: value.html_url,
  };
}

function pullRequestState(value: Record<string, unknown>): "open" | "closed" | "merged" | null {
  if (value.state === "open") {
    return "open";
  }

  if (value.state !== "closed") {
    return null;
  }

  if (value.merged === true || typeof value.merged_at === "string") {
    return "merged";
  }

  return "closed";
}

function dedupePullRequests(pullRequests: SyncedPullRequest[]): SyncedPullRequest[] {
  const byGithubId = new Map<string, SyncedPullRequest>();
  for (const pullRequest of pullRequests) {
    byGithubId.set(pullRequest.githubId, pullRequest);
  }
  return [...byGithubId.values()];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function positiveInteger(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    return null;
  }

  return value;
}
