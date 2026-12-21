import { githubHeaders } from "../auth/github.js";
import {
  GithubApiError,
  loadGithubAccessToken,
  nextPageUrl,
  readGithubBody,
} from "../auth/githubRepositories.js";
import { prisma } from "../db/prisma.js";
import { connectedPullRequestByIdWhere, isPullRequestId } from "./queries.js";

const FILES_PER_PAGE = 100;
const MAX_FILE_PAGES = 30;
const GITHUB_API_ORIGIN = "https://api.github.com";

export class PullRequestFilesNotFoundError extends Error {
  readonly status = 404;

  constructor() {
    super("Pull request not found");
    this.name = "PullRequestFilesNotFoundError";
  }
}

export type PullRequestFile = {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
  previousFilename: string | null;
  blobUrl: string | null;
  rawUrl: string | null;
};

export type ConnectedPullRequestRef = {
  number: number;
  owner: string;
  name: string;
};

type FetchLike = typeof fetch;

export async function listChangedFilesForUser(
  userId: string,
  pullRequestId: string,
): Promise<PullRequestFile[]> {
  return listChangedFiles({
    userId,
    pullRequestId,
    findPullRequest: findConnectedPullRequest,
    loadToken: loadGithubAccessToken,
  });
}

export async function listChangedFiles(options: {
  userId: string;
  pullRequestId: string;
  findPullRequest: (
    userId: string,
    pullRequestId: string,
  ) => Promise<ConnectedPullRequestRef | null>;
  loadToken: (userId: string) => Promise<string>;
  fetchImpl?: FetchLike;
  maxPages?: number;
}): Promise<PullRequestFile[]> {
  if (!isPullRequestId(options.pullRequestId)) {
    throw new PullRequestFilesNotFoundError();
  }

  const pullRequest = await options.findPullRequest(
    options.userId,
    options.pullRequestId,
  );
  if (!pullRequest) {
    throw new PullRequestFilesNotFoundError();
  }

  const accessToken = await options.loadToken(options.userId);
  return fetchChangedFiles(
    accessToken,
    pullRequest,
    options.fetchImpl ?? fetch,
    options.maxPages ?? MAX_FILE_PAGES,
  );
}

async function findConnectedPullRequest(
  userId: string,
  pullRequestId: string,
): Promise<ConnectedPullRequestRef | null> {
  const record = await prisma.pullRequest.findFirst({
    where: connectedPullRequestByIdWhere(userId, pullRequestId),
    select: {
      number: true,
      repository: { select: { owner: true, name: true } },
    },
  });

  if (!record) {
    return null;
  }

  return {
    number: record.number,
    owner: record.repository.owner,
    name: record.repository.name,
  };
}

async function fetchChangedFiles(
  accessToken: string,
  pullRequest: ConnectedPullRequestRef,
  fetchImpl: FetchLike,
  maxPages: number,
): Promise<PullRequestFile[]> {
  const files: PullRequestFile[] = [];
  let url: string | null = filesUrl(pullRequest);

  for (let page = 0; url && page < maxPages; page += 1) {
    const response = await fetchImpl(url, { headers: githubHeaders(accessToken) });

    if (response.status === 404) {
      throw new GithubApiError(404, "GitHub could not find that pull request.");
    }

    const body = await readGithubBody(response, "Could not load pull request files");
    if (!Array.isArray(body)) {
      throw new GithubApiError(502, "Could not load pull request files");
    }

    for (const item of body) {
      files.push(toPullRequestFile(item));
    }

    url = nextGithubPage(response.headers.get("link"));
  }

  if (url) {
    throw new GithubApiError(
      502,
      "The pull request has too many changed files to return completely.",
    );
  }

  return files;
}

function filesUrl(pullRequest: ConnectedPullRequestRef): string {
  const owner = encodeURIComponent(pullRequest.owner);
  const name = encodeURIComponent(pullRequest.name);
  return `${GITHUB_API_ORIGIN}/repos/${owner}/${name}/pulls/${pullRequest.number}/files?per_page=${FILES_PER_PAGE}`;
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
    throw new GithubApiError(502, "Could not load pull request files");
  }

  if (url.origin !== GITHUB_API_ORIGIN) {
    throw new GithubApiError(502, "Could not load pull request files");
  }

  return url.toString();
}

function toPullRequestFile(value: unknown): PullRequestFile {
  if (typeof value !== "object" || value === null) {
    throw new GithubApiError(502, "Could not load pull request files");
  }

  const record = value as Record<string, unknown>;
  if (
    typeof record.filename !== "string" ||
    typeof record.status !== "string" ||
    !isCount(record.additions) ||
    !isCount(record.deletions) ||
    !isCount(record.changes)
  ) {
    throw new GithubApiError(502, "Could not load pull request files");
  }

  return {
    filename: record.filename,
    status: record.status,
    additions: record.additions,
    deletions: record.deletions,
    changes: record.changes,
    patch: typeof record.patch === "string" ? record.patch : null,
    previousFilename:
      typeof record.previous_filename === "string" ? record.previous_filename : null,
    blobUrl: typeof record.blob_url === "string" ? record.blob_url : null,
    rawUrl: typeof record.raw_url === "string" ? record.raw_url : null,
  };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}
