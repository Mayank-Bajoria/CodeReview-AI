import type { RequestHandler } from "express";
import {
  authenticateAgentToken,
  prismaAgentTokenStore,
  type AgentTokenScope,
  type AgentTokenStore,
} from "../agent/tokens.js";

/**
 * Authenticates requests using ONLY an `Authorization: Bearer <token>` header.
 * Never reads browser session cookies (`req.session`) to prevent accidental
 * fallback to browser sessions on agent endpoints.
 */
export function createRequireAgentAuth(
  store: AgentTokenStore = prismaAgentTokenStore,
): RequestHandler {
  return async (req, res, next) => {
    const header = req.get("authorization");
    if (!header || !header.startsWith("Bearer ")) {
      res.status(401).json({
        error: { message: "Agent bearer token required", status: 401 },
      });
      return;
    }

    const rawToken = header.slice("Bearer ".length).trim();
    if (rawToken === "") {
      res.status(401).json({
        error: { message: "Agent bearer token required", status: 401 },
      });
      return;
    }

    try {
      const verified = await authenticateAgentToken(rawToken, store);
      if (!verified) {
        res.status(401).json({
          error: { message: "Invalid or expired agent token", status: 401 },
        });
        return;
      }

      res.locals.user = verified.user;
      res.locals.agentToken = {
        tokenId: verified.tokenId,
        scopes: verified.scopes,
      };
      next();
    } catch {
      console.error("Agent authentication check failed");
      res.status(500).json({
        error: { message: "Could not verify agent token", status: 500 },
      });
    }
  };
}

export function requireAgentScope(scope: AgentTokenScope): RequestHandler {
  return (_req, res, next) => {
    const scopes = res.locals.agentToken?.scopes;
    if (!scopes || !scopes.includes(scope)) {
      res.status(403).json({
        error: {
          message: `Insufficient token scope: ${scope} required`,
          status: 403,
        },
      });
      return;
    }
    next();
  };
}

export const requireAgentAuth = createRequireAgentAuth();
