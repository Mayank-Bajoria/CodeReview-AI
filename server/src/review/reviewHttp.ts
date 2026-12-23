import type { ReviewEngineResult } from "./runReview.js";
import type { StoredReviewRecord } from "./prismaReviewStore.js";

export type ReviewHttpResponse = {
  httpStatus: number;
  body: { review: StoredReviewRecord } | { reviews: StoredReviewRecord[] } | {
    error: { message: string; status: number };
  };
};

export async function triggerPullRequestReview(options: {
  userId: string;
  pullRequestId: string;
  runReview: (userId: string, pullRequestId: string) => Promise<ReviewEngineResult>;
  loadReview: (
    userId: string,
    pullRequestId: string,
    reviewId: string,
  ) => Promise<StoredReviewRecord | null>;
}): Promise<ReviewHttpResponse> {
  try {
    const result = await options.runReview(options.userId, options.pullRequestId);

    if (result.outcome === "not_found") {
      return notFound();
    }

    if (result.outcome === "failed") {
      return {
        httpStatus: 502,
        body: { error: { message: result.message, status: 502 } },
      };
    }

    if (result.reviewId === "") {
      return internalError();
    }

    const review = await options.loadReview(
      options.userId,
      options.pullRequestId,
      result.reviewId,
    );
    if (!review) {
      return internalError();
    }

    if (
      result.outcome === "duplicate" &&
      (review.status === "PENDING" || review.status === "PROCESSING")
    ) {
      return {
        httpStatus: 409,
        body: {
          error: { message: "A review is already in progress", status: 409 },
        },
      };
    }

    return { httpStatus: 200, body: { review } };
  } catch {
    console.error("Pull request review failed");
    return internalError();
  }
}

export async function listPullRequestReviews(options: {
  userId: string;
  pullRequestId: string;
  listReviews: (
    userId: string,
    pullRequestId: string,
  ) => Promise<StoredReviewRecord[] | null>;
}): Promise<ReviewHttpResponse> {
  try {
    const reviews = await options.listReviews(options.userId, options.pullRequestId);
    if (reviews === null) {
      return notFound();
    }

    return { httpStatus: 200, body: { reviews } };
  } catch {
    console.error("Pull request review history failed");
    return {
      httpStatus: 500,
      body: { error: { message: "Could not load reviews", status: 500 } },
    };
  }
}

function notFound(): ReviewHttpResponse {
  return {
    httpStatus: 404,
    body: { error: { message: "Pull request not found", status: 404 } },
  };
}

function internalError(): ReviewHttpResponse {
  return {
    httpStatus: 500,
    body: { error: { message: "Could not run pull request review", status: 500 } },
  };
}
