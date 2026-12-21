import { Router } from "express";

export const rootRouter = Router();

rootRouter.get("/", (_req, res) => {
  res.send("Welcome to CodeReview AI Backend!");
});
