import { prisma } from "../db/prisma.js";
import { Prisma } from "../generated/prisma/client.js";
import type { PullRequestSnapshot } from "./pullRequestEvent.js";
import type { WebhookStore } from "./handleGithubWebhook.js";

export const prismaWebhookStore: WebhookStore = {
  async findDelivery(id) {
    const delivery = await prisma.webhookDelivery.findUnique({
      where: { id },
      select: { id: true },
    });
    return delivery !== null;
  },

  async saveDelivery(id, event, action) {
    try {
      await prisma.webhookDelivery.create({
        data: { id, event, action },
      });
      return "saved";
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return "duplicate";
      }

      throw error;
    }
  },

  async findConnectedRepository(githubId) {
    return prisma.repository.findUnique({
      where: { githubId },
      select: { id: true },
    });
  },

  async savePullRequest(repositoryId, pullRequest) {
    const data = pullRequestData(pullRequest);
    const saved = await prisma.pullRequest.upsert({
      where: { githubId: pullRequest.githubId },
      create: { ...data, repositoryId },
      update: data,
      select: { id: true },
    });
    return saved.id;
  },
};

export async function findReviewUserForRepository(
  repositoryId: string,
): Promise<string | null> {
  const member = await prisma.repositoryMember.findFirst({
    where: {
      repositoryId,
      user: {
        githubCredential: { isNot: null },
      },
    },
    orderBy: { createdAt: "asc" },
    select: { userId: true },
  });

  return member?.userId ?? null;
}

function pullRequestData(pullRequest: PullRequestSnapshot) {
  return {
    githubId: pullRequest.githubId,
    number: pullRequest.number,
    title: pullRequest.title,
    description: pullRequest.description,
    authorLogin: pullRequest.authorLogin,
    headBranch: pullRequest.headBranch,
    baseBranch: pullRequest.baseBranch,
    state: pullRequest.state,
    htmlUrl: pullRequest.htmlUrl,
    headSha: pullRequest.headSha,
  };
}
