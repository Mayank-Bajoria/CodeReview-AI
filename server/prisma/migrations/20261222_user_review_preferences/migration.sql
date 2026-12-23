-- CreateTable
CREATE TABLE "UserReviewPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "autoReviewOnWebhook" BOOLEAN NOT NULL DEFAULT true,
    "minSeverity" "FindingSeverity" NOT NULL DEFAULT 'INFO',
    "includeCustomRules" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserReviewPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserReviewPreference_userId_key" ON "UserReviewPreference"("userId");

-- AddForeignKey
ALTER TABLE "UserReviewPreference" ADD CONSTRAINT "UserReviewPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
