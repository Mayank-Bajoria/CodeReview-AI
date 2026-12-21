/*
  Warnings:

  - Added the required column `baseBranch` to the `PullRequest` table without a default value. This is not possible if the table is not empty.
  - Added the required column `headBranch` to the `PullRequest` table without a default value. This is not possible if the table is not empty.
  - Added the required column `headSha` to the `PullRequest` table without a default value. This is not possible if the table is not empty.
  - Added the required column `htmlUrl` to the `PullRequest` table without a default value. This is not possible if the table is not empty.
  - Added the required column `state` to the `PullRequest` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "PullRequest" ADD COLUMN     "baseBranch" TEXT NOT NULL,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "headBranch" TEXT NOT NULL,
ADD COLUMN     "headSha" TEXT NOT NULL,
ADD COLUMN     "htmlUrl" TEXT NOT NULL,
ADD COLUMN     "state" TEXT NOT NULL;

-- CreateTable
CREATE TABLE "WebhookDelivery" (
    "id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "action" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PullRequest_headSha_idx" ON "PullRequest"("headSha");
