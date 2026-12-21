import type { RequestHandler } from "express";
import { env } from "../config/env.js";

export const requireClientOrigin: RequestHandler = (req, res, next) => {
  if (req.get("origin") !== env.clientOrigin) {
    res.status(403).json({
      error: { message: "Invalid origin", status: 403 },
    });
    return;
  }

  next();
};
