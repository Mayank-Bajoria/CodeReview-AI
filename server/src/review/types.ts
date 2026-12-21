import type { PreprocessResult } from "../pullRequests/preprocessDiff.js";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type FindingCategory =
  | "BUG"
  | "SECURITY"
  | "PERFORMANCE"
  | "MAINTAINABILITY"
  | "TESTING";

export type FindingSeverity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type ReviewFindingDraft = {
  category: FindingCategory;
  severity: FindingSeverity;
  title: string;
  description: string;
  filePath: string;
  startLine: number;
  endLine: number;
  codeSnippet: string | null;
  suggestedFix: string | null;
  confidenceScore: number;
};

export type AiReviewResult = {
  summary: string;
  qualityScore: number;
  riskLevel: RiskLevel;
  findings: ReviewFindingDraft[];
};

export interface AiReviewProvider {
  readonly name: string;
  review(input: PreprocessResult): Promise<unknown>;
}
