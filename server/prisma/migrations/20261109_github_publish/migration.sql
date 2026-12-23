-- Add GitHub publish tracking fields to Review
-- githubReviewId: the numeric ID returned by the GitHub Pull Request Reviews API
-- publishedAt:    timestamp when the review was successfully published to GitHub

ALTER TABLE "Review" ADD COLUMN "githubReviewId" TEXT;
ALTER TABLE "Review" ADD COLUMN "publishedAt" TIMESTAMP(3);

