import { randomBytes } from "node:crypto";
import { Router } from "express";
import {
  GithubNotConfiguredError,
  githubAuthorizeUrl,
  signInWithGithubCode,
} from "../auth/github.js";
import { secretsMatch } from "../auth/compare.js";
import { env } from "../config/env.js";
import { SESSION_COOKIE_NAME, sessionCookieOptions } from "../config/session.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireClientOrigin } from "../middleware/requireClientOrigin.js";

export const authRouter = Router();

function unavailable(_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }) {
  res.status(503).json({
    error: { message: "GitHub sign-in is not configured", status: 503 },
  });
}

authRouter.get("/github", (req, res, next) => {
  if (!env.github) {
    unavailable(req, res);
    return;
  }

  const state = randomBytes(32).toString("base64url");
  req.session.oauthState = state;

  req.session.save((error) => {
    if (error) {
      next(error);
      return;
    }

    res.redirect(githubAuthorizeUrl(state));
  });
});

authRouter.get("/github/callback", async (req, res, next) => {
  if (!env.github) {
    unavailable(req, res);
    return;
  }

  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const expected = req.session.oauthState;

  if (
    code === "" ||
    state === "" ||
    expected === undefined ||
    !secretsMatch(state, expected)
  ) {
    res.status(400).json({
      error: { message: "Invalid OAuth state", status: 400 },
    });
    return;
  }

  delete req.session.oauthState;

  try {
    const userId = await signInWithGithubCode(code);

    req.session.regenerate((error) => {
      if (error) {
        next(error);
        return;
      }

      req.session.userId = userId;
      req.session.save((saveError) => {
        if (saveError) {
          next(saveError);
          return;
        }

        res.redirect(env.clientOrigin);
      });
    });
  } catch (error) {
    if (error instanceof GithubNotConfiguredError) {
      unavailable(req, res);
      return;
    }

    console.error("GitHub sign-in failed");
    res.status(502).json({
      error: { message: "GitHub sign-in failed", status: 502 },
    });
  }
});

authRouter.get("/me", requireAuth, (_req, res) => {
  res.status(200).json(res.locals.user);
});

authRouter.post("/logout", requireClientOrigin, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) {
      next(error);
      return;
    }

    res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions());
    res.status(204).send();
  });
});
