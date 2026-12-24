import { githubHeaders } from "../auth/github.js";
import {
  GithubApiError,
  GithubCredentialError,
  loadGithubAccessToken,
  readGithubBody,
} from "../auth/githubRepositories.js";
import { prisma } from "../db/prisma.js";
import {
  preprocessChangedFiles,
  type PreprocessedFile,
} from "../pullRequests/preprocessDiff.js";
import { connectedPullRequestByIdWhere } from "../pullRequests/queries.js";
import type { ChangedFileInput } from "../pullRequests/preprocessDiff.js";

// ── Error types ───────────────────────────────────────────────────────────────

export class PublishNotFoundError extends Error {
  readonly status = 404;
  constructor(message: string) {
    super(message);
    this.name = "PublishNotFoundError";
  }
}

export class PublishConflictError extends Error {
  readonly status = 409;
  constructor(message: string) {
    super(message);
    this.name = "PublishConflictError";
  }
}

export class PublishValidationError extends Error {
  readonly status = 422;
  constructor(message: string) {
    super(message);
    this.name = "PublishValidationError";
  }
}

// ── Public types ──────────────────────────────────────────────────────────────

export type PublishResult = {
  githubReviewId: string;
  githubReviewUrl: string;
  commentsPublished: number;
  findingsSkipped: number;
};

export type FindingInput = {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  category: string;
  severity: string;
  title: string;
  description: string;
  suggestedFix: string | null;
};

export type PullRequestRef = {
  number: number;
  owner: string;
  name: string;
  headSha: string;
};

type GithubComment = {
  path: string;
  line: number;
  side: "RIGHT";
  body: string;
};

type FetchLike = typeof fetch;

// ── Main service function ─────────────────────────────────────────────────────

/**
 * Publishes a completed CodeReview AI review to GitHub as a pull request review
 * with inline COMMENT events. Never submits APPROVE or REQUEST_CHANGES.
 *
 * Dependency-injected for testability — all GitHub and DB calls come through
 * the options object so tests can mock them without real network calls.
 */
export async function publishReviewToGithub(options: {
  userId: string;
  pullRequestId: string;
  reviewId: string;
  findingIds?: string[];
  loadAccessToken: (userId: string) => Promise<string>;
  loadReviewWithFindings: (
    userId: string,
    pullRequestId: string,
    reviewId: string,
  ) => Promise<{
    id: string;
    status: string;
    commitSha: string;
    githubReviewId: string | null;
    publishedAt: Date | null;
    findings: FindingInput[];
    pullRequest: PullRequestRef;
  } | null>;
  loadChangedFiles: (
    userId: string,
    pullRequestId: string,
  ) => Promise<ChangedFileInput[]>;
  verifyHeadCommit: (
    accessToken: string,
    pullRequest: PullRequestRef,
    fetchImpl: FetchLike,
  ) => Promise<string>;
  submitGithubReview: (
    accessToken: string,
    pullRequest: PullRequestRef,
    commitSha: string,
    comments: GithubComment[],
    fetchImpl: FetchLike,
  ) => Promise<{ id: string; html_url: string }>;
  markPublished: (
    reviewId: string,
    githubReviewId: string,
  ) => Promise<void>;
  fetchImpl?: FetchLike;
}): Promise<PublishResult> {
  const fetchImpl = options.fetchImpl ?? fetch;

  // 1. Load review — verifies ownership, PR membership, and review existence
  const review = await options.loadReviewWithFindings(
    options.userId,
    options.pullRequestId,
    options.reviewId,
  );

  if (!review) {
    throw new PublishNotFoundError("Review not found");
  }

  // 2. Only completed reviews can be published
  if (review.status !== "COMPLETED") {
    throw new PublishValidationError(
      "Only completed reviews can be published to GitHub",
    );
  }

  // 3. Duplicate prevention — already published
  if (review.githubReviewId !== null) {
    throw new PublishConflictError("This review has already been published to GitHub");
  }

  // 4. Retrieve the decrypted GitHub access token
  const accessToken = await options.loadAccessToken(options.userId);

  // 5. Verify the PR head commit still matches the reviewed commit SHA
  //    (guards against stale reviews on force-pushed PRs)
  const currentHeadSha = await options.verifyHeadCommit(
    accessToken,
    review.pullRequest,
    fetchImpl,
  );
  if (currentHeadSha !== review.commitSha) {
    throw new PublishValidationError(
      "The pull request has been updated since this review. " +
        "Run a new review on the latest commit before publishing.",
    );
  }

  // 6. Build the set of valid changed line numbers per file
  //    We re-fetch the changed files and preprocess them to get the actual
  //    hunks. Only lines present in the diff (RIGHT side) can be anchored.
  const rawFiles = await options.loadChangedFiles(options.userId, options.pullRequestId);
  const { files: preprocessed } = preprocessChangedFiles(rawFiles);
  const validLines = buildValidLineMap(preprocessed);

  // 7. Convert findings to GitHub inline comments, skipping any that cannot
  //    be anchored to a valid changed line.
  let selectedFindings = review.findings;
  if (options.findingIds !== undefined) {
    const byId = new Map(review.findings.map((finding) => [finding.id, finding]));
    const filtered: FindingInput[] = [];
    for (const id of options.findingIds) {
      const found = byId.get(id);
      if (!found) {
        throw new PublishValidationError(
          "One or more selected findings do not belong to this review",
        );
      }
      filtered.push(found);
    }
    selectedFindings = filtered;
  }

  const { comments, skipped } = buildComments(selectedFindings, validLines);

  // 8. If there are no anchorable findings, do not create an empty GitHub review.
  if (comments.length === 0) {
    throw new PublishValidationError(
      skipped === 0
        ? "This review has no findings to publish."
        : `None of the ${skipped} finding${skipped === 1 ? "" : "s"} could be anchored to a changed line. ` +
          "GitHub inline comments require a line number inside the pull request diff.",
    );
  }

  // 9. Submit the review to GitHub
  const githubReview = await options.submitGithubReview(
    accessToken,
    review.pullRequest,
    review.commitSha,
    comments,
    fetchImpl,
  );

  // 10. Persist the GitHub review ID and publication timestamp
  await options.markPublished(review.id, String(githubReview.id));

  return {
    githubReviewId: String(githubReview.id),
    githubReviewUrl: githubReview.html_url,
    commentsPublished: comments.length,
    findingsSkipped: skipped,
  };
}

// ── Default implementations (use real Prisma + real GitHub API) ───────────────

export async function loadReviewWithFindingsForUser(
  userId: string,
  pullRequestId: string,
  reviewId: string,
) {
  const record = await prisma.review.findFirst({
    where: {
      id: reviewId,
      pullRequest: connectedPullRequestByIdWhere(userId, pullRequestId),
    },
    select: {
      id: true,
      status: true,
      commitSha: true,
      githubReviewId: true,
      publishedAt: true,
      findings: {
        select: {
          id: true,
          filePath: true,
          startLine: true,
          endLine: true,
          category: true,
          severity: true,
          title: true,
          description: true,
          suggestedFix: true,
        },
      },
      pullRequest: {
        select: {
          number: true,
          headSha: true,
          repository: { select: { owner: true, name: true } },
        },
      },
    },
  });

  if (!record) return null;

  return {
    id: record.id,
    status: record.status as string,
    commitSha: record.commitSha,
    githubReviewId: record.githubReviewId,
    publishedAt: record.publishedAt,
    findings: record.findings,
    pullRequest: {
      number: record.pullRequest.number,
      headSha: record.pullRequest.headSha,
      owner: record.pullRequest.repository.owner,
      name: record.pullRequest.repository.name,
    },
  };
}

export async function markReviewPublished(
  reviewId: string,
  githubReviewId: string,
): Promise<void> {
  await prisma.review.update({
    where: { id: reviewId },
    data: { githubReviewId, publishedAt: new Date() },
  });
}

export async function verifyPrHeadCommit(
  accessToken: string,
  pullRequest: PullRequestRef,
  fetchImpl: FetchLike,
): Promise<string> {
  const owner = encodeURIComponent(pullRequest.owner);
  const name = encodeURIComponent(pullRequest.name);
  const url = `https://api.github.com/repos/${owner}/${name}/pulls/${pullRequest.number}`;
  const response = await fetchImpl(url, { headers: githubHeaders(accessToken) });
  const body = await readGithubBody(response, "Could not verify pull request commit");
  const headSha = extractHeadSha(body);
  if (!headSha) {
    throw new GithubApiError(502, "Could not read head commit from GitHub");
  }
  return headSha;
}

export async function submitGithubPullRequestReview(
  accessToken: string,
  pullRequest: PullRequestRef,
  commitSha: string,
  comments: GithubComment[],
  fetchImpl: FetchLike,
): Promise<{ id: string; html_url: string }> {
  const owner = encodeURIComponent(pullRequest.owner);
  const name = encodeURIComponent(pullRequest.name);
  const url = `https://api.github.com/repos/${owner}/${name}/pulls/${pullRequest.number}/reviews`;

  const body = {
    commit_id: commitSha,
    // COMMENT is the only allowed event — never APPROVE or REQUEST_CHANGES.
    event: "COMMENT",
    comments,
  };

  const response = await fetchImpl(url, {
    method: "POST",
    headers: githubHeaders(accessToken),
    body: JSON.stringify(body),
  });

  if (response.status === 403) {
    throw new GithubApiError(
      403,
      "GitHub did not allow publishing the review. " +
        "Make sure the GitHub token has 'pull_request' write permission.",
    );
  }
  if (response.status === 422) {
    throw new GithubApiError(
      422,
      "GitHub rejected the review. Some comment positions may be invalid.",
    );
  }

  const responseBody = await readGithubBody(response, "Could not publish review to GitHub");

  const result = extractReviewResult(responseBody);
  if (!result) {
    throw new GithubApiError(502, "Could not publish review to GitHub");
  }

  return result;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Build a map of filename → Set<newLineNumber> for every addition or context
 * line in the preprocessed diff. These are the only positions GitHub accepts
 * for RIGHT-side inline comments.
 */
function buildValidLineMap(files: PreprocessedFile[]): Map<string, Set<number>> {
  const map = new Map<string, Set<number>>();
  for (const file of files) {
    const lines = new Set<number>();
    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        // Only addition (+) and context lines exist on the RIGHT side
        if (
          (line.type === "addition" || line.type === "context") &&
          line.newLineNumber !== null
        ) {
          lines.add(line.newLineNumber);
        }
      }
    }
    if (lines.size > 0) {
      map.set(file.filename, lines);
    }
  }
  return map;
}

/**
 * Convert review findings into GitHub inline comment objects.
 * Skips any finding whose file or startLine is not in the valid diff set.
 */
function buildComments(
  findings: FindingInput[],
  validLines: Map<string, Set<number>>,
): { comments: GithubComment[]; skipped: number } {
  const comments: GithubComment[] = [];
  let skipped = 0;

  for (const finding of findings) {
    const fileLines = validLines.get(finding.filePath);
    if (!fileLines || !fileLines.has(finding.startLine)) {
      skipped++;
      continue;
    }

    comments.push({
      path: finding.filePath,
      line: finding.startLine,
      side: "RIGHT",
      body: formatComment(finding),
    });
  }

  return { comments, skipped };
}

function formatComment(finding: FindingInput): string {
  const severityEmoji: Record<string, string> = {
    CRITICAL: "🔴",
    HIGH: "🟠",
    MEDIUM: "🟡",
    LOW: "🔵",
    INFO: "⚪",
  };
  const emoji = severityEmoji[finding.severity] ?? "⚪";
  const lines: string[] = [
    `${emoji} **${finding.severity}** · ${finding.category}`,
    "",
    `**${finding.title}**`,
    "",
    finding.description,
  ];

  if (finding.suggestedFix) {
    lines.push("", "**Suggested fix**", "", finding.suggestedFix);
  }

  lines.push("", "*Posted by CodeReview AI*");
  return lines.join("\n");
}

function extractHeadSha(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  const head = record.head;
  if (typeof head !== "object" || head === null) return null;
  const sha = (head as Record<string, unknown>).sha;
  return typeof sha === "string" ? sha : null;
}

function extractReviewResult(body: unknown): { id: string; html_url: string } | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  const id = record.id;
  const html_url = record.html_url;
  if (
    (typeof id !== "number" && typeof id !== "string") ||
    typeof html_url !== "string"
  ) {
    return null;
  }
  return { id: String(id), html_url };
}

// ── loadChangedFiles adapter ──────────────────────────────────────────────────

/**
 * Adapts the existing files.ts API to the shape publishReviewToGithub expects.
 * The publish service needs ChangedFileInput[] (not PullRequestFile[]) so it
 * can run preprocessChangedFiles itself.
 */
export async function loadChangedFilesForPublish(
  userId: string,
  pullRequestId: string,
): Promise<ChangedFileInput[]> {
  // Import lazily to avoid circular deps — files.ts is already tested separately
  const { listChangedFilesForUser } = await import("../pullRequests/files.js");
  const files = await listChangedFilesForUser(userId, pullRequestId);
  return files.map((f) => ({
    filename: f.filename,
    status: f.status,
    additions: f.additions,
    deletions: f.deletions,
    changes: f.changes,
    patch: f.patch,
    previousFilename: f.previousFilename,
  }));
}

// Re-export errors that callers may need
export { GithubCredentialError, GithubApiError };

