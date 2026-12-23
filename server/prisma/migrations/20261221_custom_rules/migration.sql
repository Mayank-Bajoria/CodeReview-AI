-- CreateTable
CREATE TABLE "CustomRule" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "repositoryId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "filePattern" TEXT,
    "category" "FindingCategory" NOT NULL DEFAULT 'MAINTAINABILITY',
    "severity" "FindingSeverity" NOT NULL DEFAULT 'MEDIUM',
    "suggestedFix" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomRule_userId_enabled_idx" ON "CustomRule"("userId", "enabled");

-- CreateIndex
CREATE INDEX "CustomRule_repositoryId_idx" ON "CustomRule"("repositoryId");

-- AddForeignKey
ALTER TABLE "CustomRule" ADD CONSTRAINT "CustomRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomRule" ADD CONSTRAINT "CustomRule_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "Repository"("id") ON DELETE CASCADE ON UPDATE CASCADE;
