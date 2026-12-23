import type { PreprocessResult, PreprocessedFile } from "../pullRequests/preprocessDiff.js";
import type {
  AiReviewResult,
  FindingCategory,
  FindingSeverity,
  ReviewFindingDraft,
  RiskLevel,
} from "./types.js";

const RISK_LEVELS = new Set<RiskLevel>(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
const CATEGORIES = new Set<FindingCategory>([
  "BUG",
  "SECURITY",
  "PERFORMANCE",
  "MAINTAINABILITY",
  "TESTING",
]);
const SEVERITIES = new Set<FindingSeverity>([
  "INFO",
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
]);
const MAX_FINDINGS = 50;

export class InvalidAiReviewError extends Error {
  constructor() {
    super("AI review response is invalid");
    this.name = "InvalidAiReviewError";
  }
}

export function parseAiReview(
  payload: unknown,
  preprocessed: PreprocessResult,
): AiReviewResult {
  if (!isRecord(payload) || !Array.isArray(payload.findings)) {
    throw new InvalidAiReviewError();
  }

  if (payload.findings.length > MAX_FINDINGS) {
    throw new InvalidAiReviewError();
  }

  const summary = boundedText(payload.summary, 4000);
  const qualityScore = score(payload.qualityScore);
  const riskLevel = enumValue(payload.riskLevel, RISK_LEVELS);
  if (summary === null || qualityScore === null || riskLevel === null) {
    throw new InvalidAiReviewError();
  }

  const files = new Map(preprocessed.files.map((file) => [file.filename, file]));
  const findings = payload.findings.map((finding) => parseFinding(finding, files));

  return { summary, qualityScore, riskLevel, findings };
}

function parseFinding(
  value: unknown,
  files: Map<string, PreprocessedFile>,
): ReviewFindingDraft {
  if (!isRecord(value)) {
    throw new InvalidAiReviewError();
  }

  const category = enumValue(value.category, CATEGORIES);
  const severity = enumValue(value.severity, SEVERITIES);
  const title = boundedText(value.title, 200);
  const description = boundedText(value.description, 8000);
  const filePath = typeof value.filePath === "string" ? value.filePath : "";
  const file = files.get(filePath);
  const startLine = lineNumber(value.startLine);
  const endLine = lineNumber(value.endLine);
  const confidenceScore = score(value.confidenceScore);
  const suggestedFix = optionalText(value.suggestedFix, 4000);
  const codeSnippet = optionalText(value.codeSnippet, 2000);

  if (
    category === null ||
    severity === null ||
    title === null ||
    description === null ||
    !file ||
    startLine === null ||
    endLine === null ||
    startLine > endLine ||
    confidenceScore === null ||
    suggestedFix === undefined ||
    codeSnippet === undefined ||
    !linesExist(file, startLine, endLine)
  ) {
    throw new InvalidAiReviewError();
  }

  return {
    category,
    severity,
    title,
    description,
    filePath,
    startLine,
    endLine,
    codeSnippet,
    suggestedFix,
    confidenceScore,
  };
}

function linesExist(file: PreprocessedFile, startLine: number, endLine: number): boolean {
  const known = new Set<number>();
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.newLineNumber !== null) known.add(line.newLineNumber);
      if (line.oldLineNumber !== null) known.add(line.oldLineNumber);
    }
  }

  for (let line = startLine; line <= endLine; line += 1) {
    if (!known.has(line)) return false;
  }

  return true;
}

function score(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100) {
    return null;
  }

  return value;
}

function lineNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return null;
  }

  return value;
}

function boundedText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length === 0 || text.length > maxLength) return null;
  return text;
}

function optionalText(value: unknown, maxLength: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text.length === 0) return null;
  if (text.length > maxLength) return undefined;
  return text;
}

function enumValue<T extends string>(value: unknown, allowed: Set<T>): T | null {
  if (typeof value !== "string" || !allowed.has(value as T)) return null;
  return value as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
