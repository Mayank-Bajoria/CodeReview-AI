export const API_URL = "http://localhost:3000";

export type AuthUser = {
  id: string;
  login: string;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
};

export const githubSignInUrl = `${API_URL}/api/auth/github`;

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  const response = await fetch(`${API_URL}/api/auth/me`, {
    credentials: "include",
  });

  if (response.status === 401) {
    return null;
  }

  if (!response.ok) {
    throw new Error("Could not check sign-in");
  }

  return (await response.json()) as AuthUser;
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

export type PullRequestSyncResult = {
  fetched: number;
  created: number;
  updated: number;
};

export async function syncRepositoryPullRequests(
  githubId: number,
): Promise<PullRequestSyncResult> {
  const response = await fetch(
    `${API_URL}/api/repositories/${githubId}/sync-pull-requests`,
    {
      method: "POST",
      credentials: "include",
    },
  );
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not sync pull requests"));
  }

  if (!isPullRequestSyncResult(body)) {
    throw new Error("Could not sync pull requests");
  }

  return body;
}

function isPullRequestSyncResult(value: unknown): value is PullRequestSyncResult {
  return (
    typeof value === "object" &&
    value !== null &&
    "fetched" in value &&
    "created" in value &&
    "updated" in value &&
    typeof value.fetched === "number" &&
    typeof value.created === "number" &&
    typeof value.updated === "number"
  );
}

export async function connectGithubRepository(githubId: number): Promise<void> {
  const response = await fetch(`${API_URL}/api/repositories/connect`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ githubId }),
  });

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not connect repository"));
  }
}

export async function fetchGithubRepositories(): Promise<GithubRepository[]> {
  const response = await fetch(`${API_URL}/api/repositories/github`, {
    credentials: "include",
  });

  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      readErrorMessage(
        body,
        response.status === 401
          ? "Sign in with GitHub to load repositories."
          : "Could not load GitHub repositories",
      ),
    );
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("repositories" in body) ||
    !Array.isArray(body.repositories)
  ) {
    throw new Error("Could not load GitHub repositories");
  }

  return body.repositories as GithubRepository[];
}

function readErrorMessage(body: unknown, fallback: string): string {
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "object" &&
    body.error !== null &&
    "message" in body.error &&
    typeof body.error.message === "string"
  ) {
    return body.error.message;
  }

  return fallback;
}

export type PullRequestSummary = {
  id: string;
  number: number;
  title: string;
  authorLogin: string;
  repositoryName: string;
  repositoryGithubId: string;
  headBranch: string;
  baseBranch: string;
  state: string;
  createdAt: string;
};

export type PullRequestDetail = PullRequestSummary & {
  description: string | null;
  htmlUrl: string;
  headSha: string;
};

export type PullRequestList = {
  pullRequests: PullRequestSummary[];
  repositories: { githubId: string; fullName: string }[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export async function fetchPullRequests(options: {
  page: number;
  state: "" | "open" | "closed";
  repositoryGithubId: string;
  search: string;
}): Promise<PullRequestList> {
  const params = new URLSearchParams({ page: String(options.page) });
  if (options.state) params.set("state", options.state);
  if (options.repositoryGithubId) params.set("repository", options.repositoryGithubId);
  if (options.search.trim()) params.set("q", options.search.trim());

  const response = await fetch(`${API_URL}/api/pull-requests?${params}`, {
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      readErrorMessage(
        body,
        response.status === 401
          ? "Sign in with GitHub to load pull requests."
          : "Could not load pull requests",
      ),
    );
  }

  if (!isPullRequestList(body)) {
    throw new Error("Could not load pull requests");
  }

  return body;
}

export async function fetchPullRequest(id: string): Promise<PullRequestDetail> {
  const response = await fetch(`${API_URL}/api/pull-requests/${id}`, {
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not load pull request"));
  }

  if (!isPullRequestDetail(body)) {
    throw new Error("Could not load pull request");
  }

  return body.pullRequest;
}

function isPullRequestDetail(
  body: unknown,
): body is { pullRequest: PullRequestDetail } {
  if (typeof body !== "object" || body === null || !("pullRequest" in body)) {
    return false;
  }

  const pullRequest = body.pullRequest;
  if (!isPullRequestSummary(pullRequest)) return false;

  const record = pullRequest as PullRequestSummary & Record<string, unknown>;
  return (
    (typeof record.description === "string" || record.description === null) &&
    typeof record.htmlUrl === "string" &&
    typeof record.headSha === "string"
  );
}

function isPullRequestList(body: unknown): body is PullRequestList {
  if (typeof body !== "object" || body === null) return false;
  const record = body as Record<string, unknown>;
  return (
    Array.isArray(record.pullRequests) &&
    record.pullRequests.every(isPullRequestSummary) &&
    Array.isArray(record.repositories) &&
    typeof record.page === "number" &&
    typeof record.total === "number" &&
    typeof record.totalPages === "number"
  );
}

function isPullRequestSummary(value: unknown): value is PullRequestSummary {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.number === "number" &&
    typeof record.title === "string" &&
    typeof record.authorLogin === "string" &&
    typeof record.repositoryName === "string" &&
    typeof record.headBranch === "string" &&
    typeof record.baseBranch === "string" &&
    typeof record.state === "string" &&
    typeof record.createdAt === "string"
  );
}

export type ReviewFinding = {
  id: string;
  category: string;
  severity: string;
  title: string;
  description: string;
  filePath: string;
  startLine: number;
  endLine: number;
  codeSnippet: string | null;
  suggestedFix: string | null;
  confidenceScore: number;
  status: string;
};

export type PullRequestReview = {
  id: string;
  status: string;
  commitSha: string;
  summary: string | null;
  qualityScore: number | null;
  riskLevel: string | null;
  issuesFound: number;
  failureMessage: string | null;
  completedAt: string | null;
  createdAt: string;
  githubReviewId: string | null;
  publishedAt: string | null;
  findings: ReviewFinding[];
};

export type PublishedReviewResult = {
  githubReviewId: string;
  githubReviewUrl: string;
  commentsPublished: number;
  findingsSkipped: number;
};

export async function publishPullRequestReview(
  pullRequestId: string,
  reviewId: string,
): Promise<PublishedReviewResult> {
  const response = await fetch(
    `${API_URL}/api/pull-requests/${pullRequestId}/reviews/${reviewId}/publish`,
    { method: "POST", credentials: "include" },
  );
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not publish review to GitHub"));
  }
  if (
    typeof body !== "object" || body === null || !("publish" in body) ||
    typeof body.publish !== "object" || body.publish === null
  ) throw new Error("Could not publish review to GitHub");
  const result = body.publish as Record<string, unknown>;
  if (
    typeof result.githubReviewId !== "string" ||
    typeof result.githubReviewUrl !== "string" ||
    typeof result.commentsPublished !== "number" ||
    typeof result.findingsSkipped !== "number"
  ) throw new Error("Could not publish review to GitHub");
  return result as PublishedReviewResult;
}

export async function fetchPullRequestReviews(
  id: string,
): Promise<PullRequestReview[]> {
  const response = await fetch(`${API_URL}/api/pull-requests/${id}/reviews`, {
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not load reviews"));
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("reviews" in body) ||
    !Array.isArray(body.reviews) ||
    !body.reviews.every(isPullRequestReview)
  ) {
    throw new Error("Could not load reviews");
  }

  return body.reviews;
}

export async function runPullRequestReview(id: string): Promise<PullRequestReview> {
  const response = await fetch(`${API_URL}/api/pull-requests/${id}/review`, {
    method: "POST",
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      readErrorMessage(
        body,
        response.status === 409
          ? "A review is already in progress"
          : "Could not run AI review",
      ),
    );
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("review" in body) ||
    !isPullRequestReview(body.review)
  ) {
    throw new Error("Could not run AI review");
  }

  return body.review;
}

function isPullRequestReview(value: unknown): value is PullRequestReview {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.status === "string" &&
    typeof record.commitSha === "string" &&
    (typeof record.summary === "string" || record.summary === null) &&
    (typeof record.qualityScore === "number" || record.qualityScore === null) &&
    (typeof record.riskLevel === "string" || record.riskLevel === null) &&
    typeof record.issuesFound === "number" &&
    (typeof record.failureMessage === "string" || record.failureMessage === null) &&
    typeof record.createdAt === "string" &&
    (typeof record.completedAt === "string" || record.completedAt === null) &&
    (typeof record.githubReviewId === "string" || record.githubReviewId === null) &&
    (typeof record.publishedAt === "string" || record.publishedAt === null) &&
    Array.isArray(record.findings) &&
    record.findings.every(isReviewFinding)
  );
}

function isReviewFinding(value: unknown): value is ReviewFinding {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.category === "string" &&
    typeof record.severity === "string" &&
    typeof record.title === "string" &&
    typeof record.description === "string" &&
    typeof record.filePath === "string" &&
    typeof record.startLine === "number" &&
    typeof record.endLine === "number" &&
    (typeof record.suggestedFix === "string" || record.suggestedFix === null) &&
    typeof record.confidenceScore === "number"
  );
}

// ── Review History ──────────────────────────────────────────────────────────

/**
 * A single completed review entry as returned by GET /api/pull-requests/reviews.
 * Does not include the full findings array — use fetchPullRequestReviews() for that.
 */
export type ReviewHistoryEntry = {
  id: string;
  status: string;
  commitSha: string;
  summary: string | null;
  qualityScore: number | null;
  riskLevel: string | null;
  issuesFound: number;
  completedAt: string | null;
  createdAt: string;
  pullRequestId: string;
  pullRequestNumber: number;
  pullRequestTitle: string;
  repositoryName: string;
};

export type ReviewHistoryList = {
  reviews: ReviewHistoryEntry[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export async function fetchAllReviews(page = 1): Promise<ReviewHistoryList> {
  const params = new URLSearchParams({ page: String(page) });
  const response = await fetch(
    `${API_URL}/api/pull-requests/reviews?${params}`,
    { credentials: "include" },
  );
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not load review history"));
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("reviews" in body) ||
    !Array.isArray((body as Record<string, unknown>).reviews)
  ) {
    throw new Error("Could not load review history");
  }

  return body as ReviewHistoryList;
}

// ── Overview ────────────────────────────────────────────────────────────────

export type OverviewStats = {
  connectedRepositories: number;
  completedReviews: number;
  totalIssues: number;
  averageQualityScore: number | null;
};

export type OverviewRecentReview = {
  id: string;
  pullRequestId: string;
  pullRequestNumber: number;
  pullRequestTitle: string;
  authorLogin: string;
  repositoryName: string;
  status: string;
  issuesFound: number;
  qualityScore: number | null;
  riskLevel: string | null;
  reviewedAt: string;
};

export type OverviewRepository = {
  id: string;
  githubId: string;
  fullName: string;
  language: string | null;
  updatedAt: string;
  openPullRequests: number;
  latestReviewStatus: string | null;
};

export type OverviewData = {
  stats: OverviewStats;
  recentReviews: OverviewRecentReview[];
  repositories: OverviewRepository[];
};

export async function fetchOverview(): Promise<OverviewData> {
  const response = await fetch(`${API_URL}/api/overview`, {
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      readErrorMessage(
        body,
        response.status === 401
          ? "Sign in with GitHub to load overview."
          : "Could not load overview",
      ),
    );
  }

  if (!isOverviewData(body)) {
    throw new Error("Could not load overview");
  }

  return body;
}

function isOverviewData(value: unknown): value is OverviewData {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.stats !== "object" || record.stats === null) return false;
  const stats = record.stats as Record<string, unknown>;
  return (
    typeof stats.connectedRepositories === "number" &&
    typeof stats.completedReviews === "number" &&
    typeof stats.totalIssues === "number" &&
    (typeof stats.averageQualityScore === "number" ||
      stats.averageQualityScore === null) &&
    Array.isArray(record.recentReviews) &&
    Array.isArray(record.repositories)
  );
}

export async function signOut(): Promise<void> {
  const response = await fetch(`${API_URL}/api/auth/logout`, {
    method: "POST",
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error("Sign out failed");
  }
}
