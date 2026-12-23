import { env } from "../config/env.js";
import { createGeminiReviewProvider, type GeminiContentClient } from "./geminiProvider.js";
import { GeminiReviewError } from "./geminiReviewError.js";
import { createLocalReviewProvider } from "./localProvider.js";
import { mockAiReviewProvider } from "./mockProvider.js";
import type { AiReviewConfig } from "./providerConfig.js";
import type { AiReviewProvider } from "./types.js";

export function reviewProviderFromConfig(
  config: AiReviewConfig,
  client?: GeminiContentClient,
): AiReviewProvider {
  if (config.provider === "mock") {
    return mockAiReviewProvider;
  }

  if (config.provider === "local") {
    return createLocalReviewProvider();
  }

  if (!config.apiKey) {
    throw new GeminiReviewError(
      "GEMINI_API_KEY is required when AI_REVIEW_PROVIDER is gemini.",
    );
  }

  return createGeminiReviewProvider({
    apiKey: config.apiKey,
    model: config.model,
    timeoutMs: config.timeoutMs,
    client,
  });
}

export function createReviewProvider(): AiReviewProvider {
  return reviewProviderFromConfig(env.aiReview);
}
