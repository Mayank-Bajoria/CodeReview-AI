export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
export const DEFAULT_GEMINI_TIMEOUT_MS = 300_000;
export const MIN_GEMINI_TIMEOUT_MS = 1_000;
export const MAX_GEMINI_TIMEOUT_MS = 600_000;

const MODEL_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

export type AiReviewConfig = {
  provider: "mock" | "gemini" | "local";
  model: string;
  apiKey: string | null;
  timeoutMs: number;
};

export function readGeminiTimeoutMs(value: string | undefined): number {
  const raw = value?.trim() ?? "";
  if (raw === "") {
    return DEFAULT_GEMINI_TIMEOUT_MS;
  }

  if (!/^[1-9][0-9]*$/.test(raw)) {
    throw new Error("GEMINI_TIMEOUT_MS must be an integer from 1000 to 600000");
  }

  return assertGeminiTimeoutMs(Number(raw));
}

export function assertGeminiTimeoutMs(value: number): number {
  if (
    !Number.isSafeInteger(value) ||
    value < MIN_GEMINI_TIMEOUT_MS ||
    value > MAX_GEMINI_TIMEOUT_MS
  ) {
    throw new Error("GEMINI_TIMEOUT_MS must be an integer from 1000 to 600000");
  }

  return value;
}

export function readAiReviewConfig(source: NodeJS.ProcessEnv): AiReviewConfig {
  const providerValue = source.AI_REVIEW_PROVIDER?.trim() || "mock";
  if (providerValue !== "mock" && providerValue !== "gemini" && providerValue !== "local") {
    throw new Error("AI_REVIEW_PROVIDER must be mock, local, or gemini");
  }

  const model = source.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  if (!MODEL_PATTERN.test(model)) {
    throw new Error("GEMINI_MODEL is invalid");
  }

  const apiKey = source.GEMINI_API_KEY?.trim() || null;
  if (providerValue === "gemini" && apiKey === null) {
    throw new Error("GEMINI_API_KEY is required when AI_REVIEW_PROVIDER is gemini");
  }

  return {
    provider: providerValue,
    model,
    apiKey: providerValue === "gemini" ? apiKey : null,
    timeoutMs: readGeminiTimeoutMs(source.GEMINI_TIMEOUT_MS),
  };
}
