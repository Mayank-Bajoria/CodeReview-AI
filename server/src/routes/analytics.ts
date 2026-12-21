import { Router } from "express";
import {
  loadAnalyticsForUser,
  parseAnalyticsRange,
  type AnalyticsStore,
} from "../analytics/analytics.js";
import { requireAuth } from "../middleware/requireAuth.js";

export function createAnalyticsRouter(store?: AnalyticsStore) {
  const router = Router();

  router.get("/", requireAuth, async (req, res) => {
    const user = res.locals.user;
    if (!user) {
      res.status(401).json({
        error: { message: "Authentication required", status: 401 },
      });
      return;
    }

    const range = parseAnalyticsRange(req.query.range);
    if (typeof range !== "string") {
      res.status(400).json({
        error: { message: range.error, status: 400 },
      });
      return;
    }

    try {
      const analytics = await loadAnalyticsForUser(user.id, range, store);
      res.status(200).json(analytics);
    } catch {
      console.error("Analytics load failed");
      res.status(500).json({
        error: { message: "Could not load analytics", status: 500 },
      });
    }
  });

  return router;
}

export const analyticsRouter = createAnalyticsRouter();
