import type { PreprocessResult } from "../pullRequests/preprocessDiff.js";
import type {
  AiReviewResult,
  FindingCategory,
  FindingSeverity,
  ReviewFindingDraft,
  RiskLevel,
} from "../review/types.js";

const MAX_FINDINGS = 50;

const SEVERITY_DEDUCTION: Record<FindingSeverity, number> = {
  CRITICAL: 25,
  HIGH: 15,
  MEDIUM: 10,
  LOW: 5,
  INFO: 2,
};

const RISK_ORDER: Record<RiskLevel, number> = {
  LOW: 0,
  MEDIUM: 1,
  HIGH: 2,
  CRITICAL: 3,
};

export type EvaluableCustomRule = {
  id: string;
  name: string;
  description: string;
  pattern: string;
  filePattern: string | null;
  category: FindingCategory;
  severity: FindingSeverity;
  suggestedFix: string | null;
  enabled: boolean;
};

export function evaluateCustomRules(
  preprocessed: PreprocessResult,
  rules: EvaluableCustomRule[],
): ReviewFindingDraft[] {
  const activeRules = rules.filter((rule) => rule.enabled);
  if (activeRules.length === 0) {
    return [];
  }

  const findings: ReviewFindingDraft[] = [];
  const seen = new Set<string>();

  for (const file of preprocessed.files) {
    if (file.changeType === "deleted") {
      continue;
    }

    for (const rule of activeRules) {
      if (
        rule.filePattern &&
        !file.filename.toLowerCase().includes(rule.filePattern.toLowerCase())
      ) {
        continue;
      }

      for (const hunk of file.hunks) {
        for (const line of hunk.lines) {
          if (line.type !== "addition" || line.newLineNumber === null) {
            continue;
          }
          if (!line.text.includes(rule.pattern)) {
            continue;
          }

          const key = `${file.filename}:${line.newLineNumber}:${rule.name}`;
          if (seen.has(key)) {
            continue;
          }
          seen.add(key);

          findings.push({
            category: rule.category,
            severity: rule.severity,
            title: rule.name,
            description: rule.description,
            filePath: file.filename,
            startLine: line.newLineNumber,
            endLine: line.newLineNumber,
            codeSnippet: line.text.trim().slice(0, 2000) || null,
            suggestedFix: rule.suggestedFix,
            confidenceScore: 95,
          });

          if (findings.length >= MAX_FINDINGS) {
            return findings;
          }
        }
      }
    }
  }

  return findings;
}

export function mergeCustomRuleFindings(
  base: AiReviewResult,
  customFindings: ReviewFindingDraft[],
): AiReviewResult {
  if (customFindings.length === 0) {
    return base;
  }

  const seen = new Set(
    base.findings.map(
      (f) => `${f.filePath}:${f.startLine}:${f.title.toLowerCase()}`,
    ),
  );
  const uniqueCustom = customFindings.filter((finding) => {
    const key = `${finding.filePath}:${finding.startLine}:${finding.title.toLowerCase()}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });

  if (uniqueCustom.length === 0) {
    return base;
  }

  const combined = [...base.findings, ...uniqueCustom].slice(0, MAX_FINDINGS);
  const deduction = uniqueCustom.reduce(
    (sum, finding) => sum + SEVERITY_DEDUCTION[finding.severity],
    0,
  );
  const qualityScore = Math.max(0, base.qualityScore - deduction);

  let riskLevel = base.riskLevel;
  for (const finding of uniqueCustom) {
    const candidate = severityToRisk(finding.severity);
    if (RISK_ORDER[candidate] > RISK_ORDER[riskLevel]) {
      riskLevel = candidate;
    }
  }

  const suffix = `Custom rules flagged ${uniqueCustom.length} ${
    uniqueCustom.length === 1 ? "issue" : "issues"
  }.`;
  const summary =
    base.findings.length === 0 &&
    base.summary.toLowerCase().includes("no issues")
      ? suffix
      : `${base.summary} ${suffix}`.slice(0, 4000);

  return {
    summary,
    qualityScore,
    riskLevel,
    findings: combined,
  };
}

function severityToRisk(severity: FindingSeverity): RiskLevel {
  if (severity === "CRITICAL") return "CRITICAL";
  if (severity === "HIGH") return "HIGH";
  if (severity === "MEDIUM") return "MEDIUM";
  return "LOW";
}
