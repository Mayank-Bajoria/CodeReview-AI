import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { loadOverviewForUser, type OverviewStore } from "../overview/overview.js";

export function createOverviewRouter(store?: OverviewStore) {
  const router = Router();

  router.get("/", requireAuth, async (_req, res) => {
    const user = res.locals.user;
    if (!user) {
      res.status(401).json({
        error: { message: "Authentication required", status: 401 },
      });
      return;
    }

    try {
      const overview = await loadOverviewForUser(user.id, store);
      res.status(200).json(overview);
    } catch {
      console.error("Overview load failed");
      res.status(500).json({
        error: { message: "Could not load overview", status: 500 },
      });
    }
  });

  return router;
}

export const overviewRouter = createOverviewRouter();
