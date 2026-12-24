import { Router, type RequestHandler, type Response } from "express";
import {
  AgentTokenNotFoundError,
  AgentTokenValidationError,
  createAgentTokenForUser,
  isAgentTokenId,
  listAgentTokensForUser,
  revokeAgentTokenForUser,
} from "../agent/tokens.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireClientOrigin } from "../middleware/requireClientOrigin.js";
import {
  loadSettingsForUser,
  SettingsValidationError,
  updatePreferencesForUser,
  type SettingsStore,
} from "../settings/settings.js";

export function createSettingsRouter(store?: SettingsStore) {
  const router = Router();

  router.get("/", requireAuth, async (_req, res) => {
    const user = res.locals.user;
    if (!user) {
      sendAuthRequired(res);
      return;
    }

    try {
      const settings = await loadSettingsForUser(user, store);
      res.status(200).json(settings);
    } catch {
      console.error("Settings load failed");
      res.status(500).json({
        error: { message: "Could not load settings", status: 500 },
      });
    }
  });

  router.patch(
    "/preferences",
    requireAuth,
    requireClientOrigin,
    async (req, res) => {
      const user = res.locals.user;
      if (!user) {
        sendAuthRequired(res);
        return;
      }

      try {
        const preferences = await updatePreferencesForUser(
          user.id,
          req.body,
          store,
        );
        res.status(200).json({ preferences });
      } catch (error) {
        if (error instanceof SettingsValidationError) {
          res
            .status(400)
            .json({ error: { message: error.message, status: 400 } });
          return;
        }
        console.error("Settings preferences update failed");
        res.status(500).json({
          error: { message: "Could not update preferences", status: 500 },
        });
      }
    },
  );

  return router;
}

const rejectBearerAuth: RequestHandler = (req, res, next) => {
  const authHeader = req.get("authorization");
  if (authHeader && authHeader.trim().toLowerCase().startsWith("bearer ")) {
    res.status(403).json({
      error: {
        message: "Browser session required to manage agent tokens",
        status: 403,
      },
    });
    return;
  }
  next();
};

// Strictly browser-session-only token management routes
export function attachAgentTokenRoutes(router: Router) {
  router.get("/agent-tokens", rejectBearerAuth, requireAuth, async (_req, res) => {
    const user = res.locals.user;
    if (!user) {
      sendAuthRequired(res);
      return;
    }

    try {
      const tokens = await listAgentTokensForUser(user.id);
      res.status(200).json({ tokens });
    } catch {
      console.error("Agent token list failed");
      res.status(500).json({
        error: { message: "Could not load agent tokens", status: 500 },
      });
    }
  });

  router.post(
    "/agent-tokens",
    rejectBearerAuth,
    requireAuth,
    requireClientOrigin,
    async (req, res) => {
      const user = res.locals.user;
      if (!user) {
        sendAuthRequired(res);
        return;
      }

      try {
        const created = await createAgentTokenForUser(user.id, req.body);
        res.status(201).json(created);
      } catch (error) {
        if (error instanceof AgentTokenValidationError) {
          res
            .status(400)
            .json({ error: { message: error.message, status: 400 } });
          return;
        }
        console.error("Agent token creation failed");
        res.status(500).json({
          error: { message: "Could not create agent token", status: 500 },
        });
      }
    },
  );

  router.delete(
    "/agent-tokens/:id",
    rejectBearerAuth,
    requireAuth,
    requireClientOrigin,
    async (req, res) => {
      const user = res.locals.user;
      if (!user) {
        sendAuthRequired(res);
        return;
      }

      const id = req.params.id;
      if (typeof id !== "string" || !isAgentTokenId(id)) {
        res.status(404).json({
          error: { message: "Agent token not found", status: 404 },
        });
        return;
      }

      try {
        await revokeAgentTokenForUser(user.id, id);
        res.status(200).json({ revoked: true });
      } catch (error) {
        if (error instanceof AgentTokenNotFoundError) {
          res
            .status(404)
            .json({ error: { message: error.message, status: 404 } });
          return;
        }
        console.error("Agent token revocation failed");
        res.status(500).json({
          error: { message: "Could not revoke agent token", status: 500 },
        });
      }
    },
  );
}

function sendAuthRequired(res: Response): void {
  res.status(401).json({
    error: { message: "Authentication required", status: 401 },
  });
}

export const settingsRouter = createSettingsRouter();
attachAgentTokenRoutes(settingsRouter);
