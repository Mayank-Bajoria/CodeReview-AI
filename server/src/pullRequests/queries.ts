export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

export type PullRequestListQuery = {
  page: number;
  pageSize: number;
  state?: "open" | "closed";
  repositoryGithubId?: string;
  search?: string;
};

export function parsePullRequestListQuery(
  query: Record<string, unknown>,
): PullRequestListQuery | { error: string } {
  const page = parsePositiveInt(query.page, 1);
  const pageSize = parsePositiveInt(query.pageSize, DEFAULT_PAGE_SIZE);

  if (page === null || pageSize === null || pageSize > MAX_PAGE_SIZE) {
    return { error: "Page and page size must be positive integers" };
  }

  const state = firstQueryValue(query.state);
  if (state !== undefined && state !== "" && state !== "open" && state !== "closed" && state !== "all") {
    return { error: "State must be open or closed" };
  }

  const repositoryGithubId = firstQueryValue(query.repository);
  if (
    repositoryGithubId !== undefined &&
    repositoryGithubId !== "" &&
    !/^[1-9][0-9]{0,19}$/.test(repositoryGithubId)
  ) {
    return { error: "Repository filter must be a GitHub repository id" };
  }

  const search = firstQueryValue(query.q)?.trim();
  if (search !== undefined && search.length > 100) {
    return { error: "Search must be 100 characters or fewer" };
  }

  return {
    page,
    pageSize,
    state: state === "open" || state === "closed" ? state : undefined,
    repositoryGithubId: repositoryGithubId || undefined,
    search: search || undefined,
  };
}

export function connectedPullRequestWhere(
  userId: string,
  query: PullRequestListQuery,
) {
  return {
    ...(query.state
      ? {
          state:
            query.state === "closed"
              ? { in: ["closed", "merged"] }
              : query.state,
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            { title: { contains: query.search, mode: "insensitive" as const } },
            { authorLogin: { contains: query.search, mode: "insensitive" as const } },
            {
              repository: {
                fullName: { contains: query.search, mode: "insensitive" as const },
              },
            },
          ],
        }
      : {}),
    repository: {
      ...(query.repositoryGithubId ? { githubId: query.repositoryGithubId } : {}),
      members: { some: { userId } },
    },
  };
}

export function connectedPullRequestByIdWhere(userId: string, id: string) {
  return {
    id,
    repository: {
      members: { some: { userId } },
    },
  };
}

export function isPullRequestId(id: string): boolean {
  return /^c[a-z0-9]{8,32}$/.test(id);
}

function parsePositiveInt(value: unknown, fallback: number): number | null {
  const raw = firstQueryValue(value);
  if (raw === undefined || raw === "") {
    return fallback;
  }

  if (!/^[1-9][0-9]*$/.test(raw)) {
    return null;
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) {
    return null;
  }

  return parsed;
}

function firstQueryValue(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    return typeof value[0] === "string" ? value[0] : undefined;
  }

  return typeof value === "string" ? value : undefined;
}
