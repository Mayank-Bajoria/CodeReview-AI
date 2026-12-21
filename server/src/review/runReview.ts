import { GithubApiError, GithubCredentialError } from "../auth/githubRepositories.js";
import {
  preprocessChangedFiles,
  type ChangedFileInput,
} from "../pullRequests/preprocessDiff.js";
import { GeminiReviewError } from "./geminiReviewError.js";
import { LocalReviewError } from "./localProvider.js";
import { InvalidAiReviewError } from "./parseAiReview.js";
import { parseAiReview } from "./parseAiReview.js";
import type { AiReviewProvider, AiReviewResult } from "./types.js";

export type ReviewSubject = {
  id: string;
  headSha: string;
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
    const review = parseAiReview(raw, preprocessed);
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
