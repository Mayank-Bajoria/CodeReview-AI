import { GithubApiError, GithubCredentialError } from "../auth/githubRepositories.js";
import {
  preprocessChangedFiles,
  type ChangedFileInput,
} from "../pullRequests/preprocessDiff.js";
import {
  evaluateCustomRules,
  mergeCustomRuleFindings,
  type EvaluableCustomRule,
} from "../rules/evaluateCustomRules.js";
import {
  DEFAULT_REVIEW_PREFERENCES,
  type ReviewPreferences,
} from "../settings/settings.js";
import { GeminiReviewError } from "./geminiReviewError.js";
import { LocalReviewError } from "./localProvider.js";
import { InvalidAiReviewError } from "./parseAiReview.js";
import { parseAiReview } from "./parseAiReview.js";
import type { AiReviewProvider, AiReviewResult } from "./types.js";

export type ReviewSubject = {
  id: string;
  headSha: string;
  repositoryId?: string;
};

export type StoredReview = {
  id: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
};

export type ReviewClaim =
  | { outcome: "run"; id: string; resumed: boolean }
  | { outcome: "existing"; id: string };

export type ReviewStore = {
  claim(pullRequestId: string, commitSha: string): Promise<ReviewClaim>;
  markProcessing(reviewId: string): Promise<void>;
  complete(reviewId: string, review: AiReviewResult): Promise<void>;
  fail(reviewId: string, message: string): Promise<void>;
};

export type ReviewEngineResult =
  | { outcome: "not_found" }
  | { outcome: "duplicate"; reviewId: string }
  | { outcome: "completed"; reviewId: string }
  | { outcome: "failed"; reviewId: string; message: string };

export async function runPullRequestReview(options: {
  userId: string;
  pullRequestId: string;
  provider: AiReviewProvider;
  findPullRequest: (
    userId: string,
    pullRequestId: string,
  ) => Promise<ReviewSubject | null>;
  loadChangedFiles: (
    userId: string,
    pullRequestId: string,
  ) => Promise<ChangedFileInput[]>;
  loadEnabledRules?: (
    userId: string,
    repositoryId?: string,
  ) => Promise<EvaluableCustomRule[]>;
  loadPreferences?: (userId: string) => Promise<ReviewPreferences>;
  store: ReviewStore;
}): Promise<ReviewEngineResult> {
  const pullRequest = await options.findPullRequest(
    options.userId,
    options.pullRequestId,
  );
  if (!pullRequest) {
    return { outcome: "not_found" };
  }

  const claim = await options.store.claim(pullRequest.id, pullRequest.headSha);
  if (claim.outcome === "existing") {
    return { outcome: "duplicate", reviewId: claim.id };
  }

  try {
    if (!claim.resumed) {
      await options.store.markProcessing(claim.id);
    }
    const files = await options.loadChangedFiles(
      options.userId,
      options.pullRequestId,
    );
    const preprocessed = preprocessChangedFiles(files);
    const raw = await options.provider.review(preprocessed);
    const baseReview = parseAiReview(raw, preprocessed);
    const preferences = options.loadPreferences
      ? await options.loadPreferences(options.userId)
      : DEFAULT_REVIEW_PREFERENCES;
    const enabledRules =
      preferences.includeCustomRules && options.loadEnabledRules
        ? await options.loadEnabledRules(options.userId, pullRequest.repositoryId)
        : [];
    const customFindings = evaluateCustomRules(preprocessed, enabledRules);
    const merged = mergeCustomRuleFindings(baseReview, customFindings);
    const minRank = SEVERITY_RANK[preferences.minSeverity];
    const filteredFindings =
      minRank > 0
        ? merged.findings.filter(
            (finding) => SEVERITY_RANK[finding.severity] >= minRank,
          )
        : merged.findings;
    const review =
      filteredFindings.length === merged.findings.length
        ? merged
        : { ...merged, findings: filteredFindings };
    await options.store.complete(claim.id, review);
    return { outcome: "completed", reviewId: claim.id };
  } catch (error) {
    const message = safeReviewError(error);
    try {
      await options.store.fail(claim.id, message);
    } catch {
      console.error("Could not record review failure");
    }
    return { outcome: "failed", reviewId: claim.id, message };
  }
}

const SEVERITY_RANK: Record<"INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL", number> = {
  INFO: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

function safeReviewError(error: unknown): string {
  if (error instanceof InvalidAiReviewError) {
    return error.message;
  }

  if (error instanceof GithubCredentialError || error instanceof GithubApiError) {
    return error.message;
  }

  if (error instanceof GeminiReviewError || error instanceof LocalReviewError) {
    return error.message;
  }

  return "Review failed";
}
