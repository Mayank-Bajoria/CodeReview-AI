/*
  Warnings:

  - Added the required column `fullName` to the `Repository` table without a default value. This is not possible if the table is not empty.
  - Added the required column `htmlUrl` to the `Repository` table without a default value. This is not possible if the table is not empty.
  - Added the required column `isPrivate` to the `Repository` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Repository" ADD COLUMN     "defaultBranch" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "fullName" TEXT NOT NULL,
ADD COLUMN     "htmlUrl" TEXT NOT NULL,
ADD COLUMN     "isPrivate" BOOLEAN NOT NULL;
