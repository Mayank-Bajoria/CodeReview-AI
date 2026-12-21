import { githubHeaders } from "./github.js";
import { prisma } from "../db/prisma.js";
import { decryptSecret } from "./tokenCrypto.js";

const REPOS_URL =
  "https://api.github.com/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member";
const MAX_PAGES = 5;

export class GithubCredentialError extends Error {
  readonly status = 401;

  constructor(message: string) {
    super(message);
    this.name = "GithubCredentialError";
  }
}

export class GithubApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GithubApiError";
    this.status = status;
  }
}

export type GithubRepository = {
  id: number;
  name: string;
  fullName: string;
  description: string | null;
  private: boolean;
  defaultBranch: string | null;
  htmlUrl: string;
  language: string | null;
  updatedAt: string;
  connected: boolean;
};

type GithubRepositoryDetails = Omit<GithubRepository, "connected"> & {
  owner: string;
};

export async function listGithubRepositoriesForUser(
  userId: string,
): Promise<GithubRepository[]> {
  const accessToken = await loadGithubAccessToken(userId);
  const [repositories, connectedIds] = await Promise.all([
    fetchAccessibleRepositories(accessToken),
    connectedGithubIds(userId),
  ]);

  return repositories.map((repository) =>
    toPublicRepository(
      repository,
      connectedIds.has(String(repository.id)),
    ),
  );
}

export async function connectGithubRepositoryForUser(
  userId: string,
  githubId: number,
): Promise<GithubRepository> {
  const accessToken = await loadGithubAccessToken(userId);
  const repository = await fetchAccessibleRepository(accessToken, githubId);

  await prisma.$transaction(async (tx) => {
    const saved = await tx.repository.upsert({
      where: { githubId: String(repository.id) },
      create: repositoryData(repository),
      update: repositoryData(repository),
    });

    await tx.repositoryMember.upsert({
      where: {
        userId_repositoryId: {
          userId,
          repositoryId: saved.id,
        },
      },
      create: {
        userId,
        repositoryId: saved.id,
      },
      update: {},
    });
  });

  return toPublicRepository(repository, true);
}

function toPublicRepository(
  repository: GithubRepositoryDetails,
  connected: boolean,
): GithubRepository {
  return {
    id: repository.id,
    name: repository.name,
    fullName: repository.fullName,
    description: repository.description,
    private: repository.private,
    defaultBranch: repository.defaultBranch,
    htmlUrl: repository.htmlUrl,
    language: repository.language,
    updatedAt: repository.updatedAt,
    connected,
  };
}

export async function loadGithubAccessToken(userId: string): Promise<string> {
  const credential = await prisma.githubCredential.findUnique({
    where: { userId },
    select: { accessTokenEnc: true },
  });

  if (!credential) {
    throw new GithubCredentialError(
      "GitHub account is not connected. Sign in again.",
    );
  }

  try {
    return decryptSecret(credential.accessTokenEnc);
  } catch {
    console.error("Failed to decrypt GitHub credential");
    throw new GithubCredentialError("GitHub access expired. Sign in again.");
  }
}

async function connectedGithubIds(userId: string): Promise<Set<string>> {
  const memberships = await prisma.repositoryMember.findMany({
    where: { userId },
    select: { repository: { select: { githubId: true } } },
  });

  return new Set(memberships.map((membership) => membership.repository.githubId));
}

function repositoryData(repository: GithubRepositoryDetails) {
  return {
    githubId: String(repository.id),
    owner: repository.owner,
    name: repository.name,
    fullName: repository.fullName,
    description: repository.description,
    isPrivate: repository.private,
    defaultBranch: repository.defaultBranch,
    htmlUrl: repository.htmlUrl,
    language: repository.language,
  };
}

async function fetchAccessibleRepositories(
  accessToken: string,
): Promise<GithubRepositoryDetails[]> {
  const repositories: GithubRepositoryDetails[] = [];
  let url: string | null = REPOS_URL;

  for (let page = 0; url && page < MAX_PAGES; page += 1) {
    const response = await fetch(url, { headers: githubHeaders(accessToken) });
    const body = await readGithubBody(response, "Could not load GitHub repositories");

    if (!Array.isArray(body)) {
      throw new GithubApiError(502, "Could not load GitHub repositories");
    }

    for (const item of body) {
      const repository = toRepository(item);
      if (repository) {
        repositories.push(repository);
      }
    }

    url = nextPageUrl(response.headers.get("link"));
  }

  return repositories;
}

async function fetchAccessibleRepository(
  accessToken: string,
  githubId: number,
): Promise<GithubRepositoryDetails> {
  const response = await fetch(
    `https://api.github.com/repositories/${githubId}`,
    { headers: githubHeaders(accessToken) },
  );

  if (response.status === 404) {
    throw new GithubApiError(403, "You cannot access that repository.");
  }

  const body = await readGithubBody(
    response,
    "Could not verify repository access",
  );
  const repository = toRepository(body);

  if (!repository || repository.id !== githubId) {
    throw new GithubApiError(502, "Could not verify repository access");
  }

  return repository;
}

export async function readGithubBody(
  response: Response,
  failureMessage: string,
): Promise<unknown> {
  if (response.status === 401) {
    throw new GithubCredentialError("GitHub access expired. Sign in again.");
  }

  if (response.status === 403) {
    if (response.headers.get("x-ratelimit-remaining") === "0") {
      throw new GithubApiError(429, "GitHub rate limit reached. Try again shortly.");
    }

    throw new GithubApiError(
      403,
      "GitHub did not allow repository access. Sign in again to grant it.",
    );
  }

  if (!response.ok) {
    console.error("GitHub request failed", response.status);
    throw new GithubApiError(502, failureMessage);
  }

  return response.json();
}

function toRepository(value: unknown): GithubRepositoryDetails | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== "number" ||
    typeof record.name !== "string" ||
    typeof record.full_name !== "string" ||
    typeof record.html_url !== "string" ||
    typeof record.updated_at !== "string" ||
    typeof record.private !== "boolean"
  ) {
    return null;
  }

  const owner = ownerLogin(record.owner) ?? ownerFromFullName(record.full_name);
  if (!owner) {
    return null;
  }

  return {
    id: record.id,
    owner,
    name: record.name,
    fullName: record.full_name,
    description: typeof record.description === "string" ? record.description : null,
    private: record.private,
    defaultBranch:
      typeof record.default_branch === "string" ? record.default_branch : null,
    htmlUrl: record.html_url,
    language: typeof record.language === "string" ? record.language : null,
    updatedAt: record.updated_at,
  };
}

function ownerLogin(value: unknown): string | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }

  const login = (value as Record<string, unknown>).login;
  return typeof login === "string" && login.length > 0 ? login : null;
}

function ownerFromFullName(fullName: string): string | null {
  const slash = fullName.indexOf("/");
  if (slash <= 0) {
    return null;
  }

  return fullName.slice(0, slash);
}

export function nextPageUrl(link: string | null): string | null {
  if (!link) {
    return null;
  }

  for (const part of link.split(",")) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match?.[1]) {
      return match[1];
    }
  }

  return null;
}
