-- DropIndex
DROP INDEX "Review_pullRequestId_commitSha_idx";

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "failureMessage" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Review_pullRequestId_commitSha_key" ON "Review"("pullRequestId", "commitSha");
