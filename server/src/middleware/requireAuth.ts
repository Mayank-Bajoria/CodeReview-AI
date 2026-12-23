import type { RequestHandler } from "express";
import { prisma } from "../db/prisma.js";

export type AuthenticatedUser = {
  id: string;
  login: string;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
};

const userSelect = {
  id: true,
  login: true,
  name: true,
  email: true,
  avatarUrl: true,
} as const;

export const requireAuth: RequestHandler = async (req, res, next) => {
  const userId = req.session.userId;

  if (!userId) {
    res.status(401).json({
      error: { message: "Authentication required", status: 401 },
    });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: userSelect,
  });

  if (!user) {
    res.status(401).json({
      error: { message: "Authentication required", status: 401 },
    });
    return;
  }

  res.locals.user = user;
  next();
};
