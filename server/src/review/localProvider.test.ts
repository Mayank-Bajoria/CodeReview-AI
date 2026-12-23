import "dotenv/config";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import type { PreprocessResult } from "../pullRequests/preprocessDiff.js";
import { reviewProviderFromConfig } from "./createReviewProvider.js";
import { createLocalReviewProvider } from "./localProvider.js";
import { parseAiReview } from "./parseAiReview.js";

const hasRuff = spawnSync("ruff", ["--version"], { encoding: "utf8" }).status === 0;

describe("local static analysis provider", () => {
  it("reports genuine JavaScript findings from ESLint", async () => {
    const source = [
      "function add(a, b) {",
      "  const unusedLabel = \"unused\";",
      "  eval(a);",
      "  return a + b;",
      "}",
      "",
      "add(1, 2);",
    ].join("\n");
    const input = addedFile("src/app.js", source);
    const raw = await createLocalReviewProvider().review(input);
    const review = parseAiReview(raw, input);
    const unused = review.findings.find((finding) => finding.title === "no-unused-vars");
    const evaluation = review.findings.find((finding) => finding.title === "no-eval");

    assert.equal(review.findings.some((finding) => finding.title === "Sample finding"), false);
    assert.ok(unused);
    assert.equal(unused.filePath, "src/app.js");
    assert.equal(unused.startLine, 2);
    assert.equal(unused.category, "MAINTAINABILITY");
    assert.equal(unused.severity, "MEDIUM");
    assert.match(unused.description, /unusedLabel/);
    assert.ok(evaluation);
    assert.equal(evaluation.filePath, "src/app.js");
    assert.equal(evaluation.startLine, 3);
    assert.equal(evaluation.category, "SECURITY");
    assert.equal(evaluation.severity, "HIGH");
    assert.match(evaluation.description, /eval/);
    assert.equal(review.riskLevel, "HIGH");
  });

  it("returns no findings for JavaScript that ESLint accepts", async () => {
    const input = addedFile(
      "src/clean.js",
      ["function add(a, b) {", "  return a + b;", "}", "", "add(1, 2);"].join("\n"),
    );
    const raw = await createLocalReviewProvider().review(input);
    const review = parseAiReview(raw, input);

    assert.deepEqual(review.findings, []);
    assert.equal(review.qualityScore, 100);
    assert.equal(review.riskLevel, "LOW");
    assert.match(review.summary, /no issues/);
  });

  it("detects undefined JavaScript variables", async () => {
    const input = addedFile(
      "src/undefined.js",
      "export function totalWithShipping(total) { return total + shippingFee; }",
    );
    const review = parseAiReview(await createLocalReviewProvider().review(input), input);
    const finding = review.findings.find((item) => item.title === "no-undef");

    assert.ok(finding);
    assert.equal(finding.startLine, 1);
    assert.equal(finding.category, "BUG");
    assert.equal(finding.severity, "HIGH");
    assert.match(finding.description, /shippingFee/);
  });

  it("accepts the browser globals used by JavaScript demos", async () => {
    const input = addedFile(
      "src/browser.js",
      'export function readValue() { console.log(localStorage.getItem("value")); }',
    );
    const review = parseAiReview(await createLocalReviewProvider().review(input), input);

    assert.equal(review.findings.some((item) => item.title === "no-undef"), false);
    assert.deepEqual(review.findings, []);
  });

  it("reports genuine Python findings from Ruff", { skip: !hasRuff }, async () => {
    const source = [
      "def add(a, b):",
      "    unused_label = \"unused\"",
      "    eval(a)",
      "    return a + b",
      "",
      "add(1, 2)",
    ].join("\n");
    const input = addedFile("src/app.py", source);
    const review = parseAiReview(await createLocalReviewProvider().review(input), input);
    const unused = review.findings.find((finding) => finding.title === "F841");
    const evaluation = review.findings.find((finding) => finding.title === "S307");

    assert.ok(unused);
    assert.equal(unused.filePath, "src/app.py");
    assert.equal(unused.startLine, 2);
    assert.equal(unused.category, "MAINTAINABILITY");
    assert.match(unused.description, /unused_label/);
    assert.ok(evaluation);
    assert.equal(evaluation.filePath, "src/app.py");
    assert.equal(evaluation.startLine, 3);
    assert.equal(evaluation.category, "SECURITY");
    assert.match(evaluation.description, /eval/);
  });

  it("returns no findings for Python that Ruff accepts", { skip: !hasRuff }, async () => {
    const input = addedFile(
      "src/clean.py",
      ["def add(a, b):", "    return a + b", "", "add(1, 2)"].join("\n"),
    );
    const review = parseAiReview(await createLocalReviewProvider().review(input), input);

    assert.deepEqual(review.findings, []);
    assert.equal(review.qualityScore, 100);
  });

  it("selects the local provider without a Gemini key", () => {
    const provider = reviewProviderFromConfig({
      provider: "local",
      model: "gemini-3.8-flash",
      apiKey: null,
      timeoutMs: 300_000,
    });

    assert.equal(provider.name, "local");
  });
});

function addedFile(filename: string, source: string): PreprocessResult {
  const lines = source.split("\n");
  return {
    files: [
      {
        filename,
        previousFilename: null,
        changeType: "added",
        additions: lines.length,
        deletions: 0,
        hunks: [
          {
            header: `@@ -0,0 +1,${lines.length} @@`,
            oldStart: 0,
            oldLines: 0,
            newStart: 1,
            newLines: lines.length,
            lines: lines.map((text, index) => ({
              type: "addition",
              text,
              newLineNumber: index + 1,
              oldLineNumber: null,
            })),
          },
        ],
      },
    ],
    skipped: [],
    inputBytes: source.length,
  };
}
