import cors from "cors";
import express from "express";
import session from "express-session";
import { PrismaSessionStore } from "./auth/prismaSessionStore.js";
import { env } from "./config/env.js";
import { SESSION_COOKIE_NAME, sessionCookieOptions } from "./config/session.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { agentRouter } from "./routes/agent.js";
import { analyticsRouter } from "./routes/analytics.js";
import { authRouter } from "./routes/auth.js";
import { healthRouter } from "./routes/health.js";
import { overviewRouter } from "./routes/overview.js";
import { pullRequestsRouter } from "./routes/pullRequests.js";
import { repositoriesRouter } from "./routes/repositories.js";
import { rootRouter } from "./routes/root.js";
import { rulesRouter } from "./routes/rules.js";
import { settingsRouter } from "./routes/settings.js";
import { githubWebhookRouter } from "./routes/webhooks.js";

export function createApp() {
  const app = express();

  if (env.isProduction) {
    app.set("trust proxy", 1);
  }

  app.use(
    cors({
      origin: env.clientOrigin,
      credentials: true,
    }),
  );
  app.use(
    "/api/webhooks/github",
    express.raw({ type: "application/json", limit: "1mb" }),
    githubWebhookRouter,
  );
  app.use(express.json());
  app.use(
    session({
      name: SESSION_COOKIE_NAME,
      secret: env.sessionSecret,
      store: new PrismaSessionStore(),
      resave: false,
      saveUninitialized: false,
      cookie: sessionCookieOptions(),
    }),
  );

  app.use(rootRouter);
  app.use("/api", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/agent", agentRouter);
  app.use("/api/analytics", analyticsRouter);
  app.use("/api/overview", overviewRouter);
  app.use("/api/repositories", repositoriesRouter);
  app.use("/api/rules", rulesRouter);
  app.use("/api/settings", settingsRouter);
  app.use("/api/pull-requests", pullRequestsRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
