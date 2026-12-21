import { Router, type Response } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { requireClientOrigin } from "../middleware/requireClientOrigin.js";
import {
  createCustomRuleForUser,
  deleteCustomRuleForUser,
  isRuleId,
  listCustomRulesForUser,
  RuleNotFoundError,
  RuleValidationError,
  updateCustomRuleForUser,
  type CustomRuleStore,
} from "../rules/customRules.js";

export function createRulesRouter(store?: CustomRuleStore) {
  const router = Router();

  router.get("/", requireAuth, async (_req, res) => {
    const user = res.locals.user;
    if (!user) {
      sendAuthRequired(res);
      return;
    }

    try {
      const result = await listCustomRulesForUser(user.id, store);
      res.status(200).json(result);
    } catch {
      console.error("Custom rules list failed");
      res.status(500).json({
        error: { message: "Could not load custom rules", status: 500 },
      });
    }
  });

  router.post("/", requireAuth, requireClientOrigin, async (req, res) => {
    const user = res.locals.user;
    if (!user) {
      sendAuthRequired(res);
      return;
    }

    try {
      const rule = await createCustomRuleForUser(user.id, req.body, store);
      res.status(201).json({ rule });
    } catch (error) {
      handleRuleError(res, error, "Could not create custom rule");
    }
  });

  router.patch("/:id", requireAuth, requireClientOrigin, async (req, res) => {
    const user = res.locals.user;
    if (!user) {
      sendAuthRequired(res);
      return;
    }

    const id = req.params.id;
    if (typeof id !== "string" || !isRuleId(id)) {
      res.status(404).json({
        error: { message: "Custom rule not found", status: 404 },
      });
      return;
    }

    try {
      const rule = await updateCustomRuleForUser(user.id, id, req.body, store);
      res.status(200).json({ rule });
    } catch (error) {
      handleRuleError(res, error, "Could not update custom rule");
    }
  });

  router.delete("/:id", requireAuth, requireClientOrigin, async (req, res) => {
    const user = res.locals.user;
    if (!user) {
      sendAuthRequired(res);
      return;
    }

    const id = req.params.id;
    if (typeof id !== "string" || !isRuleId(id)) {
      res.status(404).json({
        error: { message: "Custom rule not found", status: 404 },
      });
      return;
    }

    try {
      await deleteCustomRuleForUser(user.id, id, store);
      res.status(200).json({ deleted: true });
    } catch (error) {
      handleRuleError(res, error, "Could not delete custom rule");
    }
  });

  return router;
}

function handleRuleError(
  res: Response,
  error: unknown,
  fallback: string,
): void {
  if (error instanceof RuleValidationError) {
    res.status(400).json({ error: { message: error.message, status: 400 } });
    return;
  }
  if (error instanceof RuleNotFoundError) {
    res.status(404).json({ error: { message: error.message, status: 404 } });
    return;
  }
  console.error("Custom rule operation failed");
  res.status(500).json({ error: { message: fallback, status: 500 } });
}

function sendAuthRequired(res: Response): void {
  res.status(401).json({
    error: { message: "Authentication required", status: 401 },
  });
}

export const rulesRouter = createRulesRouter();
