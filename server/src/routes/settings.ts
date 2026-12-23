import { Router, type Response } from "express";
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

function sendAuthRequired(res: Response): void {
  res.status(401).json({
    error: { message: "Authentication required", status: 401 },
  });
}

export const settingsRouter = createSettingsRouter();
