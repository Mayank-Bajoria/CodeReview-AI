import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PreprocessResult, PreprocessedFile } from "../pullRequests/preprocessDiff.js";
import type {
  AiReviewProvider,
  AiReviewResult,
  FindingCategory,
  FindingSeverity,
  ReviewFindingDraft,
  RiskLevel,
} from "./types.js";

const MAX_FINDINGS = 50;
const ANALYSIS_TIMEOUT_MS = 30_000;
const ESLINT_CONFIG = `export default [
  {
    files: ["**/*.{js,jsx,mjs}"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { console: "readonly", localStorage: "readonly" },
    },
    rules: {
      "no-undef": "error",
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-debugger": "error",
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-duplicate-case": "error",
      "no-constant-binary-expression": "error",
      "no-cond-assign": "error",
      "no-unsafe-negation": "error",
      "no-unsafe-finally": "error",
      "no-func-assign": "error",
      "no-obj-calls": "error",
      "use-isnan": "error",
      "valid-typeof": "error",
      "no-self-compare": "error",
      "no-constant-condition": "warn",
      "no-fallthrough": "warn",
      "eqeqeq": "warn",
      "no-unused-vars": ["warn", { args: "none" }],
    },
  },
  {
    files: ["**/*.cjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: { console: "readonly", localStorage: "readonly" },
    },
    rules: {
      "no-undef": "error",
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-debugger": "error",
      "no-unreachable": "error",
      "no-unused-vars": ["warn", { args: "none" }],
      "eqeqeq": "warn",
    },
  },
];
`;

const JAVASCRIPT_EXTENSIONS = new Set([".js", ".jsx", ".mjs", ".cjs"]);
const PYTHON_EXTENSION = ".py";
const RUFF_SELECT = "F,S,E711,E712,E722,B";

const SECURITY_ESLINT = new Set(["no-eval", "no-implied-eval"]);
const MAINTAINABILITY_ESLINT = new Set(["no-unused-vars"]);

export class LocalReviewError extends Error {
  constructor() {
    super("Local static analysis failed.");
    this.name = "LocalReviewError";
  }
}

type PreparedFile = {
  filename: string;
  source: string;
  knownLines: Set<number>;
  lineText: Map<number, string>;
  complete: boolean;
};

type ToolFinding = {
  ruleId: string;
  message: string;
  line: number;
  endLine: number;
  severity: FindingSeverity;
  category: FindingCategory;
  suggestedFix: string | null;
  fatal: boolean;
};

type CommandResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export function createLocalReviewProvider(): AiReviewProvider {
  return {
    name: "local",
    async review(input: PreprocessResult): Promise<AiReviewResult> {
      const prepared = input.files.flatMap(prepareFile);
      if (prepared.length === 0) {
        return reviewFromFindings([]);
      }

      const directory = await mkdtemp(path.join(tmpdir(), "codereview-local-"));
      try {
        const written = new Map<string, PreparedFile>();
        for (const file of prepared) {
          const destination = path.join(directory, "sources", file.filename);
          await mkdir(path.dirname(destination), { recursive: true });
          await writeFile(destination, file.source, "utf8");
          written.set(resolvedPath(destination), file);
        }

        const findings = [
          ...(await analyzeJavaScript(directory, prepared, written)),
          ...(await analyzePython(directory, prepared, written)),
        ];
        return reviewFromFindings(findings);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}

function prepareFile(file: PreprocessedFile): PreparedFile[] {
  const relative = safeRelative(file.filename);
  if (relative === null || !supportedExtension(relative)) {
    return [];
  }

  const useNew = file.hunks.some((hunk) =>
    hunk.lines.some((line) => line.newLineNumber !== null),
  );
  const lineText = new Map<number, string>();
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const number = useNew ? line.newLineNumber : line.oldLineNumber;
      if (number !== null && !lineText.has(number)) {
        lineText.set(number, line.text);
      }
    }
  }

  if (lineText.size === 0) {
    return [];
  }

  const maxLine = Math.max(...lineText.keys());
  const rows: string[] = [];
  let complete = true;
  for (let number = 1; number <= maxLine; number += 1) {
    const text = lineText.get(number);
    if (text === undefined) {
      complete = false;
      rows.push("");
    } else {
      rows.push(text);
    }
  }

  return [
    {
      filename: relative,
      source: `${rows.join("\n")}\n`,
      knownLines: new Set(lineText.keys()),
      lineText,
      complete,
    },
  ];
}

function safeRelative(filename: string): string | null {
  if (filename.includes("\0") || path.isAbsolute(filename) || path.win32.isAbsolute(filename)) {
    return null;
  }

  const normalized = path.posix.normalize(filename);
  if (
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/") ||
    normalized.includes("\\")
  ) {
    return null;
  }

  return normalized;
}

function supportedExtension(filename: string): boolean {
  const extension = path.posix.extname(filename);
  return JAVASCRIPT_EXTENSIONS.has(extension) || extension === PYTHON_EXTENSION;
}

async function analyzeJavaScript(
  directory: string,
  files: PreparedFile[],
  written: Map<string, PreparedFile>,
): Promise<ReviewFindingDraft[]> {
  const sources = files.filter((file) => JAVASCRIPT_EXTENSIONS.has(path.posix.extname(file.filename)));
  if (sources.length === 0) {
    return [];
  }

  const eslint = await findEslint();
  if (eslint === null) {
    return [];
  }

  const configName = `eslint.config.${randomUUID()}.js`;
  await writeFile(path.join(directory, configName), ESLINT_CONFIG, "utf8");
  const result = await runCommand(eslint, [
    "--config",
    configName,
    "--format",
    "json",
    "--no-ignore",
    ...sources.map((file) => path.join("sources", file.filename)),
  ], directory);
  if (result === "missing") {
    return [];
  }
  const reports = parseJsonArray(result.stdout);
  if (reports === null || result.code > 1) {
    throw new LocalReviewError();
  }

  return reports.flatMap((report) => {
    const file = matchFile(report, written);
    if (!file || !Array.isArray(report.messages)) {
      return [];
    }

    return report.messages.flatMap((message) =>
      toDraft(file, eslintFinding(message), file.complete),
    );
  });
}

async function analyzePython(
  directory: string,
  files: PreparedFile[],
  written: Map<string, PreparedFile>,
): Promise<ReviewFindingDraft[]> {
  const sources = files.filter((file) => path.posix.extname(file.filename) === PYTHON_EXTENSION);
  if (sources.length === 0) {
    return [];
  }

  const result = await runCommand("ruff", [
    "check",
    "--select",
    RUFF_SELECT,
    "--output-format",
    "json",
    ...sources.map((file) => path.join("sources", file.filename)),
  ], directory);
  if (result === "missing") {
    return [];
  }

  const reports = parseJsonArray(result.stdout);
  if (reports === null || result.code > 1) {
    throw new LocalReviewError();
  }

  return reports.flatMap((report) => {
    const file = matchFile(report, written);
    return toDraft(file, ruffFinding(report), file?.complete ?? false);
  });
}

function eslintFinding(message: Record<string, unknown>): ToolFinding | null {
  if (typeof message.message !== "string" || message.message.trim() === "") {
    return null;
  }

  const ruleId = typeof message.ruleId === "string" ? message.ruleId : "";
  const fatal = message.fatal === true;
  if (ruleId === "" && !fatal) {
    return null;
  }

  const line = positiveInteger(message.line);
  if (line === null) {
    return null;
  }

  const severity = message.severity === 2 || fatal ? "HIGH" : "MEDIUM";
  return {
    ruleId: ruleId === "" ? "syntax" : ruleId,
    message: message.message.trim(),
    line,
    endLine: positiveInteger(message.endLine) ?? line,
    severity,
    category: categoryForEslint(ruleId, fatal),
    suggestedFix: suggestionText(message.suggestions),
    fatal,
  };
}

function ruffFinding(report: Record<string, unknown>): ToolFinding | null {
  const location = isRecord(report.location) ? report.location : null;
  const line = location ? positiveInteger(location.row) : null;
  const end = isRecord(report.end_location) ? positiveInteger(report.end_location.row) : null;
  const code = typeof report.code === "string" ? report.code : "";
  const message = typeof report.message === "string" ? report.message.trim() : "";
  if (line === null || code === "" || message === "") {
    return null;
  }

  const fix = isRecord(report.fix) && typeof report.fix.message === "string"
    ? report.fix.message.trim()
    : "";
  return {
    ruleId: code,
    message,
    line,
    endLine: end ?? line,
    severity: report.severity === "warning" ? "MEDIUM" : "HIGH",
    category: code.startsWith("S") ? "SECURITY" : code === "F841" || code === "F401" ? "MAINTAINABILITY" : "BUG",
    suggestedFix: fix === "" ? null : fix,
    fatal: false,
  };
}

function categoryForEslint(ruleId: string, fatal: boolean): FindingCategory {
  if (fatal) return "BUG";
  if (SECURITY_ESLINT.has(ruleId)) return "SECURITY";
  if (MAINTAINABILITY_ESLINT.has(ruleId)) return "MAINTAINABILITY";
  return "BUG";
}

function suggestionText(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  const first = value.find((item) => isRecord(item) && typeof item.desc === "string");
  if (!isRecord(first) || typeof first.desc !== "string") return null;
  const text = first.desc.trim();
  return text === "" ? null : text.slice(0, 4000);
}

function toDraft(
  file: PreparedFile | undefined,
  finding: ToolFinding | null,
  allowFatal: boolean,
): ReviewFindingDraft[] {
  if (!file || !finding) return [];
  if (finding.fatal && !allowFatal) return [];
  if (!file.knownLines.has(finding.line)) return [];

  const endLine = finding.endLine >= finding.line && rangeKnown(file, finding.line, finding.endLine)
    ? finding.endLine
    : finding.line;
  const snippet = file.lineText.get(finding.line)?.trim() ?? "";
  return [
    {
      category: finding.category,
      severity: finding.severity,
      title: finding.ruleId.slice(0, 200),
      description: finding.message.slice(0, 4000),
      filePath: file.filename,
      startLine: finding.line,
      endLine,
      codeSnippet: snippet === "" ? null : snippet.slice(0, 2000),
      suggestedFix: finding.suggestedFix,
      confidenceScore: finding.severity === "HIGH" ? 90 : 75,
    },
  ];
}

function rangeKnown(file: PreparedFile, start: number, end: number): boolean {
  for (let line = start; line <= end; line += 1) {
    if (!file.knownLines.has(line)) return false;
  }
  return true;
}

function reviewFromFindings(findings: ReviewFindingDraft[]): AiReviewResult {
  const unique = dedupe(findings).slice(0, MAX_FINDINGS);
  unique.sort((left, right) =>
    left.filePath.localeCompare(right.filePath) || left.startLine - right.startLine,
  );
  const penalty = unique.reduce((total, finding) => total + penaltyFor(finding.severity), 0);
  return {
    summary:
      unique.length === 0
        ? "Local static analysis found no issues in the changed files."
        : `Local static analysis found ${unique.length} issue${unique.length === 1 ? "" : "s"} in the changed files.`,
    qualityScore: Math.max(0, 100 - penalty),
    riskLevel: riskFor(unique),
    findings: unique,
  };
}

function dedupe(findings: ReviewFindingDraft[]): ReviewFindingDraft[] {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const key = `${finding.filePath}:${finding.startLine}:${finding.title}:${finding.description}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function penaltyFor(severity: FindingSeverity): number {
  switch (severity) {
    case "CRITICAL":
      return 30;
    case "HIGH":
      return 20;
    case "MEDIUM":
      return 10;
    case "LOW":
      return 5;
    case "INFO":
      return 2;
  }
}

function riskFor(findings: ReviewFindingDraft[]): RiskLevel {
  const ranks: Record<RiskLevel, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
  let selected: RiskLevel = "LOW";
  for (const finding of findings) {
    const risk: RiskLevel = finding.severity === "INFO" ? "LOW" : finding.severity;
    if (ranks[risk] > ranks[selected]) selected = risk;
  }
  return selected;
}

function matchFile(
  report: Record<string, unknown>,
  written: Map<string, PreparedFile>,
): PreparedFile | undefined {
  const raw = typeof report.filePath === "string"
    ? report.filePath
    : typeof report.filename === "string"
      ? report.filename
      : "";
  if (raw === "") return undefined;
  return written.get(resolvedPath(raw));
}

function resolvedPath(filePath: string): string {
  try {
    return realpathSync(filePath);
  } catch {
    return path.resolve(filePath);
  }
}

function parseJsonArray(stdout: string): Array<Record<string, unknown>> | null {
  try {
    const parsed: unknown = JSON.parse(stdout);
    if (!Array.isArray(parsed) || !parsed.every(isRecord)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function findEslint(): Promise<string | null> {
  if (await commandExists("eslint")) return "eslint";
  let directory = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    const localCandidate = path.join(directory, "node_modules", ".bin", "eslint");
    if (existsSync(localCandidate)) return localCandidate;
    const clientCandidate = path.join(directory, "client", "node_modules", ".bin", "eslint");
    if (existsSync(clientCandidate)) return clientCandidate;
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

async function commandExists(command: string): Promise<boolean> {
  return (await runCommand(command, ["--version"], process.cwd())) !== "missing";
}

function runCommand(
  command: string,
  args: string[],
  cwd: string,
): Promise<CommandResult | "missing"> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { cwd, timeout: ANALYSIS_TIMEOUT_MS, maxBuffer: 8_000_000, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ code: 0, stdout: String(stdout), stderr: String(stderr) });
          return;
        }

        const code = (error as NodeJS.ErrnoException).code;
        if (code === "ENOENT" || code === "EACCES") {
          resolve("missing");
          return;
        }

        if ("killed" in error && error.killed) {
          reject(new LocalReviewError());
          return;
        }

        resolve({
          code: typeof code === "number" ? code : 1,
          stdout: String(stdout),
          stderr: String(stderr),
        });
      },
    );
  });
}

function positiveInteger(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) return null;
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
