import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PreprocessResult } from "../pullRequests/preprocessDiff.js";
import { InvalidAiReviewError, parseAiReview } from "./parseAiReview.js";

const preprocessed: PreprocessResult = {
  inputBytes: 10,
  skipped: [],
  files: [
    {
      filename: "src/app.ts",
      previousFilename: null,
      changeType: "modified",
      additions: 1,
      deletions: 1,
      hunks: [
        {
          header: "@@ -4,2 +4,2 @@",
          oldStart: 4,
          oldLines: 2,
          newStart: 4,
          newLines: 2,
          lines: [
            { type: "deletion", text: "old", newLineNumber: null, oldLineNumber: 4 },
            { type: "addition", text: "new", newLineNumber: 4, oldLineNumber: null },
            { type: "context", text: "tail", newLineNumber: 5, oldLineNumber: 5 },
          ],
        },
      ],
    },
  ],
};

function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    summary: "The change is small.",
    qualityScore: 80,
    riskLevel: "LOW",
    findings: [
      {
        category: "BUG",
        severity: "MEDIUM",
        title: "Off-by-one",
        description: "The new line changes the boundary.",
        filePath: "src/app.ts",
        startLine: 4,
        endLine: 5,
        confidenceScore: 90,
        suggestedFix: "Compare against the previous index.",
      },
    ],
    ...overrides,
  };
}

describe("AI review parser", () => {
  it("accepts a review whose lines belong to the preprocessed diff", () => {
    const review = parseAiReview(validPayload(), preprocessed);
    assert.equal(review.qualityScore, 80);
    assert.equal(review.riskLevel, "LOW");
    assert.equal(review.findings[0]?.filePath, "src/app.ts");
    assert.equal(review.findings[0]?.suggestedFix, "Compare against the previous index.");
  });

  it("rejects malformed responses, scores, and enum values", () => {
    const cases = [
      null,
      "not-json-object",
      validPayload({ summary: "  " }),
      validPayload({ qualityScore: 101 }),
      validPayload({ qualityScore: 80.5 }),
      validPayload({ riskLevel: "low" }),
      validPayload({ findings: [{ ...validPayload().findings[0], confidenceScore: -1 }] }),
      validPayload({ findings: [{ ...validPayload().findings[0], category: "STYLE" }] }),
    ];

    for (const payload of cases) {
      assert.throws(() => parseAiReview(payload, preprocessed), InvalidAiReviewError);
    }
  });

  it("rejects file paths and line numbers that are not in the changed files", () => {
    const cases = [
      validPayload({
        findings: [{ ...validPayload().findings[0], filePath: "../secrets.env" }],
      }),
      validPayload({
        findings: [{ ...validPayload().findings[0], startLine: 4, endLine: 9 }],
      }),
      validPayload({
        findings: [{ ...validPayload().findings[0], startLine: 0, endLine: 4 }],
      }),
      validPayload({
        findings: [{ ...validPayload().findings[0], startLine: 5, endLine: 4 }],
      }),
    ];

    for (const payload of cases) {
      assert.throws(() => parseAiReview(payload, preprocessed), InvalidAiReviewError);
    }
  });
});
