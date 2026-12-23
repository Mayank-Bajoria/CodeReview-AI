const GEMINI_REVIEW_ERRORS = [
  "GEMINI_API_KEY is required when AI_REVIEW_PROVIDER is gemini.",
  "Gemini rate limit reached. Try again shortly.",
  "Gemini is temporarily unavailable. Try again shortly.",
  "Gemini request timed out.",
  "Gemini review request failed.",
] as const;

export type GeminiReviewErrorMessage = (typeof GEMINI_REVIEW_ERRORS)[number];

export class GeminiReviewError extends Error {
  constructor(message: GeminiReviewErrorMessage) {
    super(message);
    this.name = "GeminiReviewError";
  }
}
