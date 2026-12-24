export const API_URL =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") ||
  "http://localhost:3000";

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

// ── Analytics ───────────────────────────────────────────────────────────────

export type AnalyticsRange = "7d" | "30d" | "90d" | "all";

export type AnalyticsSummary = {
  totalReviews: number;
  completedReviews: number;
  failedReviews: number;
  totalIssues: number;
  averageQualityScore: number | null;
};

export type AnalyticsTrendPoint = {
  date: string;
  totalReviews: number;
  completedReviews: number;
  failedReviews: number;
  totalIssues: number;
  averageQualityScore: number | null;
};

export type SeverityBreakdown = {
  severity: string;
  count: number;
};

export type CategoryBreakdown = {
  category: string;
  count: number;
};

export type RepositoryAnalytics = {
  id: string;
  fullName: string;
  language: string | null;
  totalReviews: number;
  completedReviews: number;
  totalIssues: number;
  averageQualityScore: number | null;
};

export type AnalyticsData = {
  range: AnalyticsRange;
  summary: AnalyticsSummary;
  trends: AnalyticsTrendPoint[];
  issuesBySeverity: SeverityBreakdown[];
  issuesByCategory: CategoryBreakdown[];
  repositoryStats: RepositoryAnalytics[];
};

export async function fetchAnalytics(
  range: AnalyticsRange,
): Promise<AnalyticsData> {
  const params = new URLSearchParams({ range });
  const response = await fetch(`${API_URL}/api/analytics?${params}`, {
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      readErrorMessage(
        body,
        response.status === 401
          ? "Sign in with GitHub to view analytics."
          : "Could not load analytics",
      ),
    );
  }

  if (!isAnalyticsData(body)) {
    throw new Error("Could not load analytics");
  }

  return body;
}

function isAnalyticsData(value: unknown): value is AnalyticsData {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.summary !== "object" || record.summary === null) return false;
  const summary = record.summary as Record<string, unknown>;
  return (
    typeof record.range === "string" &&
    typeof summary.totalReviews === "number" &&
    typeof summary.completedReviews === "number" &&
    typeof summary.failedReviews === "number" &&
    typeof summary.totalIssues === "number" &&
    (typeof summary.averageQualityScore === "number" ||
      summary.averageQualityScore === null) &&
    Array.isArray(record.trends) &&
    Array.isArray(record.issuesBySeverity) &&
    Array.isArray(record.issuesByCategory) &&
    Array.isArray(record.repositoryStats)
  );
}

// ── Custom Rules ────────────────────────────────────────────────────────────

export type RuleCategory =
  | "BUG"
  | "SECURITY"
  | "PERFORMANCE"
  | "MAINTAINABILITY"
  | "TESTING";

export type RuleSeverity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type CustomRule = {
  id: string;
  repositoryId: string | null;
  repositoryName: string | null;
  name: string;
  description: string;
  pattern: string;
  filePattern: string | null;
  category: RuleCategory;
  severity: RuleSeverity;
  suggestedFix: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CustomRulePayload = {
  repositoryId: string | null;
  name: string;
  description: string;
  pattern: string;
  filePattern: string | null;
  category: RuleCategory;
  severity: RuleSeverity;
  suggestedFix: string | null;
  enabled?: boolean;
};

export type CustomRulesList = {
  rules: CustomRule[];
  repositories: { id: string; fullName: string }[];
};

export async function fetchCustomRules(): Promise<CustomRulesList> {
  const response = await fetch(`${API_URL}/api/rules`, {
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      readErrorMessage(
        body,
        response.status === 401
          ? "Sign in with GitHub to manage custom rules."
          : "Could not load custom rules",
      ),
    );
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("rules" in body) ||
    !Array.isArray((body as Record<string, unknown>).rules)
  ) {
    throw new Error("Could not load custom rules");
  }

  return body as CustomRulesList;
}

export async function createCustomRule(
  payload: CustomRulePayload,
): Promise<CustomRule> {
  const response = await fetch(`${API_URL}/api/rules`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not create custom rule"));
  }

  if (typeof body !== "object" || body === null || !("rule" in body)) {
    throw new Error("Could not create custom rule");
  }

  return (body as { rule: CustomRule }).rule;
}

export async function updateCustomRule(
  id: string,
  payload: Partial<CustomRulePayload>,
): Promise<CustomRule> {
  const response = await fetch(`${API_URL}/api/rules/${id}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not update custom rule"));
  }

  if (typeof body !== "object" || body === null || !("rule" in body)) {
    throw new Error("Could not update custom rule");
  }

  return (body as { rule: CustomRule }).rule;
}

export async function deleteCustomRule(id: string): Promise<void> {
  const response = await fetch(`${API_URL}/api/rules/${id}`, {
    method: "DELETE",
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not delete custom rule"));
  }
}

// ── Settings ────────────────────────────────────────────────────────────────

export type ReviewPreferences = {
  autoReviewOnWebhook: boolean;
  minSeverity: RuleSeverity;
  includeCustomRules: boolean;
};

export type SettingsData = {
  account: AuthUser;
  githubConnection: {
    connected: boolean;
    login: string;
    scope: string | null;
    connectedRepositories: number;
    updatedAt: string | null;
  };
  preferences: ReviewPreferences;
  aiProvider: {
    provider: "local" | "gemini" | "mock";
    model: string | null;
    statusLabel: string;
    description: string;
  };
};

export async function fetchSettings(): Promise<SettingsData> {
  const response = await fetch(`${API_URL}/api/settings`, {
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      readErrorMessage(
        body,
        response.status === 401
          ? "Sign in with GitHub to view settings."
          : "Could not load settings",
      ),
    );
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("account" in body) ||
    !("githubConnection" in body) ||
    !("preferences" in body) ||
    !("aiProvider" in body)
  ) {
    throw new Error("Could not load settings");
  }

  return body as SettingsData;
}

export async function updateReviewPreferences(
  payload: Partial<ReviewPreferences>,
): Promise<ReviewPreferences> {
  const response = await fetch(`${API_URL}/api/settings/preferences`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      readErrorMessage(body, "Could not update review preferences"),
    );
  }

  if (typeof body !== "object" || body === null || !("preferences" in body)) {
    throw new Error("Could not update review preferences");
  }

  return (body as { preferences: ReviewPreferences }).preferences;
}

export type AgentTokenScope = "review" | "publish";

export type AgentTokenSummary = {
  id: string;
  name: string;
  prefix: string;
  scopes: AgentTokenScope[];
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type CreatedAgentToken = {
  token: AgentTokenSummary;
  rawToken: string;
};

export async function fetchAgentTokens(): Promise<AgentTokenSummary[]> {
  const response = await fetch(`${API_URL}/api/settings/agent-tokens`, {
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not load agent tokens"));
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("tokens" in body) ||
    !Array.isArray((body as Record<string, unknown>).tokens)
  ) {
    throw new Error("Could not load agent tokens");
  }

  return (body as { tokens: AgentTokenSummary[] }).tokens;
}

export async function createAgentToken(payload: {
  name: string;
  scopes: AgentTokenScope[];
  expiresInDays: number;
}): Promise<CreatedAgentToken> {
  const response = await fetch(`${API_URL}/api/settings/agent-tokens`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not create agent token"));
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("token" in body) ||
    !("rawToken" in body)
  ) {
    throw new Error("Could not create agent token");
  }

  return body as CreatedAgentToken;
}

export async function revokeAgentToken(id: string): Promise<void> {
  const response = await fetch(`${API_URL}/api/settings/agent-tokens/${id}`, {
    method: "DELETE",
    credentials: "include",
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(readErrorMessage(body, "Could not revoke agent token"));
  }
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
