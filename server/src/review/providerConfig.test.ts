import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
  readAiReviewConfig,
} from "./providerConfig.js";

const apiKey = "gemini-test-key-should-not-leak";

describe("AI review provider configuration", () => {
  it("uses the mock provider when no provider is selected", () => {
    assert.deepEqual(readAiReviewConfig({}), {
      provider: "mock",
      model: DEFAULT_GEMINI_MODEL,
      apiKey: null,
      timeoutMs: DEFAULT_GEMINI_TIMEOUT_MS,
    });
  });

  it("keeps the mock provider when a Gemini key is present", () => {
    const config = readAiReviewConfig({
      AI_REVIEW_PROVIDER: "mock",
      GEMINI_API_KEY: apiKey,
    });

    assert.equal(config.provider, "mock");
    assert.equal(config.apiKey, null);
    assert.equal(JSON.stringify(config).includes(apiKey), false);
  });

  it("selects Gemini only when the provider and API key are set", () => {
    assert.deepEqual(
      readAiReviewConfig({
        AI_REVIEW_PROVIDER: "gemini",
        GEMINI_API_KEY: apiKey,
        GEMINI_MODEL: "gemini-3.8-flash",
      }),
      {
        provider: "gemini",
        model: "gemini-3.8-flash",
        apiKey,
        timeoutMs: 300_000,
      },
    );
  });

  it("uses the default Gemini model when the model is omitted", () => {
    const config = readAiReviewConfig({
      AI_REVIEW_PROVIDER: "gemini",
      GEMINI_API_KEY: apiKey,
    });

    assert.equal(config.model, "gemini-3.8-flash");
    assert.equal(config.timeoutMs, 300_000);
  });

  it("accepts a custom Gemini timeout and rejects values outside 1 to 600 seconds", () => {
    const config = readAiReviewConfig({
      AI_REVIEW_PROVIDER: "gemini",
      GEMINI_API_KEY: apiKey,
      GEMINI_TIMEOUT_MS: "90000",
    });

    assert.equal(config.timeoutMs, 90_000);
    for (const value of ["0", "-1", "999", "600001", "180000.5", "abc"]) {
      assert.throws(
        () =>
          readAiReviewConfig({
            AI_REVIEW_PROVIDER: "mock",
            GEMINI_TIMEOUT_MS: value,
          }),
        /GEMINI_TIMEOUT_MS must be an integer from 1000 to 600000/,
      );
    }
  });

  it("rejects Gemini selection without an API key", () => {
    assert.throws(
      () => readAiReviewConfig({ AI_REVIEW_PROVIDER: "gemini", GEMINI_API_KEY: " " }),
      (error: unknown) =>
        error instanceof Error &&
        error.message === "GEMINI_API_KEY is required when AI_REVIEW_PROVIDER is gemini",
    );
  });

  it("selects local analysis without reading the Gemini key", () => {
    const config = readAiReviewConfig({
      AI_REVIEW_PROVIDER: "local",
      GEMINI_API_KEY: apiKey,
    });

    assert.equal(config.provider, "local");
    assert.equal(config.apiKey, null);
    assert.equal(JSON.stringify(config).includes(apiKey), false);
  });

  it("rejects an unknown provider and an invalid model", () => {
    assert.throws(
      () => readAiReviewConfig({ AI_REVIEW_PROVIDER: "openai" }),
      /AI_REVIEW_PROVIDER must be mock, local, or gemini/,
    );
    assert.throws(
      () =>
        readAiReviewConfig({
          AI_REVIEW_PROVIDER: "gemini",
          GEMINI_API_KEY: apiKey,
          GEMINI_MODEL: "gemini model",
        }),
      /GEMINI_MODEL is invalid/,
    );
  });
});
