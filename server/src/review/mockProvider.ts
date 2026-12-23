import type { PreprocessResult } from "../pullRequests/preprocessDiff.js";
import type { AiReviewProvider } from "./types.js";

export const mockAiReviewProvider: AiReviewProvider = {
  name: "mock",
  async review(input: PreprocessResult): Promise<unknown> {
    const file = input.files[0];
    const line = file?.hunks
      .flatMap((hunk) => hunk.lines)
      .find((item) => item.newLineNumber !== null || item.oldLineNumber !== null);
    const lineNumber = line?.newLineNumber ?? line?.oldLineNumber ?? null;

    return {
      summary: "Mock review completed without calling an AI provider.",
      qualityScore: 88,
      riskLevel: "LOW",
      findings:
        file && lineNumber !== null
          ? [
              {
                category: "MAINTAINABILITY",
                severity: "INFO",
                title: "Sample finding",
                description: "This deterministic finding is only for testing the review engine.",
                filePath: file.filename,
                startLine: lineNumber,
                endLine: lineNumber,
                confidenceScore: 75,
                suggestedFix: null,
              },
            ]
          : [],
    };
  },
};
