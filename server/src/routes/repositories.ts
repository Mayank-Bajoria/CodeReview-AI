import { Router } from "express";
import {
  GithubApiError,
  GithubCredentialError,
  connectGithubRepositoryForUser,
  listGithubRepositoriesForUser,
} from "../auth/githubRepositories.js";
import { Prisma } from "../generated/prisma/client.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireClientOrigin } from "../middleware/requireClientOrigin.js";
import {
  RepositoryNotFoundError,
  syncRepositoryPullRequestsForUser,
} from "../pullRequests/sync.js";
import type { Response } from "express";

export const repositoriesRouter = Router();

repositoriesRouter.get("/github", requireAuth, async (_req, res) => {
  const user = res.locals.user;

  if (!user) {
    sendAuthRequired(res);
    return;
  }

  try {
    const repositories = await listGithubRepositoriesForUser(user.id);
    res.status(200).json({ repositories });
  } catch (error) {
    sendRepositoryFailure(
      res,
      error,
      "GitHub repository list failed",
      "Could not load GitHub repositories",
    );
  }
});

repositoriesRouter.post(
  "/connect",
  requireAuth,
  requireClientOrigin,
  async (req, res) => {
    const user = res.locals.user;

    if (!user) {
      sendAuthRequired(res);
      return;
    }

    const githubId = githubIdFromBody(req.body);
    if (githubId === null) {
      res.status(400).json({
        error: { message: "A GitHub repository id is required", status: 400 },
      });
      return;
    }

    try {
      const repository = await connectGithubRepositoryForUser(user.id, githubId);
      res.status(200).json({ repository });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        res.status(409).json({
          error: {
            message: "That repository conflicts with an existing connection.",
            status: 409,
          },
        });
        return;
      }

      sendRepositoryFailure(
        res,
        error,
        "GitHub repository connect failed",
        "Could not connect repository",
      );
    }
  },
);

repositoriesRouter.post(
  "/:id/sync-pull-requests",
  requireAuth,
  requireClientOrigin,
  async (req, res) => {
    const user = res.locals.user;

    if (!user) {
      sendAuthRequired(res);
      return;
    }

    const repositoryGithubId = req.params.id;
    if (
      typeof repositoryGithubId !== "string" ||
      !/^[1-9][0-9]{0,19}$/.test(repositoryGithubId)
    ) {
      res.status(404).json({
        error: { message: "Repository not found", status: 404 },
      });
      return;
    }

    try {
      const counts = await syncRepositoryPullRequestsForUser(
        user.id,
        repositoryGithubId,
      );
      res.status(200).json(counts);
    } catch (error) {
      if (error instanceof RepositoryNotFoundError) {
        res.status(404).json({
          error: { message: error.message, status: 404 },
        });
        return;
      }

      sendRepositoryFailure(
        res,
        error,
        "Pull request sync failed",
        "Could not sync pull requests",
      );
    }
  },
);

function githubIdFromBody(body: unknown): number | null {
  if (typeof body !== "object" || body === null || !("githubId" in body)) {
    return null;
  }

  const githubId = body.githubId;
  if (typeof githubId !== "number" || !Number.isSafeInteger(githubId) || githubId <= 0) {
    return null;
  }

  return githubId;
}

function sendAuthRequired(res: Response): void {
  res.status(401).json({
    error: { message: "Authentication required", status: 401 },
  });
}

function sendRepositoryFailure(
  res: Response,
  error: unknown,
  logMessage: string,
  fallback: string,
): void {
  if (error instanceof GithubCredentialError || error instanceof GithubApiError) {
    res.status(error.status).json({
      error: { message: error.message, status: error.status },
    });
    return;
  }

  console.error(logMessage);
  res.status(502).json({
    error: { message: fallback, status: 502 },
  });
}
