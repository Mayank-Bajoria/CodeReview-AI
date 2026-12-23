import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { preprocessChangedFiles, type ChangedFileInput } from "./preprocessDiff.js";

function changedFile(overrides: Partial<ChangedFileInput> = {}): ChangedFileInput {
  return {
    filename: "src/app.ts",
    status: "modified",
    additions: 1,
    deletions: 1,
    changes: 2,
    patch: null,
    previousFilename: null,
    ...overrides,
  };
}

describe("pull request diff preprocessing", () => {
  it("extracts new-file line numbers for an added file", () => {
    const result = preprocessChangedFiles([
      changedFile({
        filename: "src/new.ts",
        status: "added",
        additions: 2,
        deletions: 0,
        changes: 2,
        patch: ["@@ -0,0 +1,2 @@", "+first", "+second"].join("\n"),
      }),
    ]);

    const file = result.files[0];
    assert.equal(file?.changeType, "added");
    assert.equal(file?.additions, 2);
    assert.equal(file?.deletions, 0);
    assert.deepEqual(
      file?.hunks[0]?.lines.map((line) => [line.type, line.newLineNumber, line.text]),
      [
        ["addition", 1, "first"],
        ["addition", 2, "second"],
      ],
    );
    assert.equal(result.skipped.length, 0);
  });

  it("keeps deletions without new-file line numbers", () => {
    const result = preprocessChangedFiles([
      changedFile({
        filename: "src/old.ts",
        status: "removed",
        additions: 0,
        deletions: 2,
        changes: 2,
        patch: ["@@ -1,2 +0,0 @@", "-first", "-second"].join("\n"),
      }),
    ]);

    assert.equal(result.files[0]?.changeType, "deleted");
    assert.deepEqual(
      result.files[0]?.hunks[0]?.lines.map((line) => [
        line.type,
        line.oldLineNumber,
        line.newLineNumber,
      ]),
      [
        ["deletion", 1, null],
        ["deletion", 2, null],
      ],
    );
  });

  it("parses a modified file across multiple hunks", () => {
    const result = preprocessChangedFiles([
      changedFile({
        additions: 2,
        deletions: 1,
        changes: 3,
        patch: [
          "@@ -10,3 +10,3 @@",
          " context",
          "-old",
          "+new",
          " tail",
          "@@ -40,1 +40,2 @@",
          " kept",
          "+extra",
        ].join("\n"),
      }),
    ]);

    const hunks = result.files[0]?.hunks ?? [];
    assert.equal(hunks.length, 2);
    assert.deepEqual(
      hunks[0]?.lines.map((line) => [line.type, line.oldLineNumber, line.newLineNumber, line.text]),
      [
        ["context", 10, 10, "context"],
        ["deletion", 11, null, "old"],
        ["addition", null, 11, "new"],
        ["context", 12, 12, "tail"],
      ],
    );
    assert.deepEqual(
      hunks[1]?.lines.map((line) => [line.type, line.newLineNumber, line.text]),
      [
        ["context", 40, "kept"],
        ["addition", 41, "extra"],
      ],
    );
  });

  it("preserves the previous filename of a renamed file", () => {
    const result = preprocessChangedFiles([
      changedFile({
        filename: "src/renamed.ts",
        previousFilename: "src/original.ts",
        status: "renamed",
        additions: 1,
        deletions: 1,
        patch: ["@@ -1 +1 @@", "-old", "+new"].join("\n"),
      }),
    ]);

    assert.equal(result.files[0]?.changeType, "renamed");
    assert.equal(result.files[0]?.filename, "src/renamed.ts");
    assert.equal(result.files[0]?.previousFilename, "src/original.ts");
    assert.equal(result.files[0]?.additions, 1);
    assert.equal(result.files[0]?.deletions, 1);
    assert.equal(result.files[0]?.hunks[0]?.lines[1]?.newLineNumber, 1);
  });

  it("skips missing patches and binary files without throwing", () => {
    const result = preprocessChangedFiles([
      changedFile({ filename: "assets/logo.png", status: "added", patch: null }),
      changedFile({
        filename: "assets/icon.png",
        status: "modified",
        patch: "Binary files a/assets/icon.png and b/assets/icon.png differ",
      }),
      changedFile({ filename: "src/blank.ts", status: "modified", patch: "   " }),
    ]);

    assert.equal(result.files.length, 0);
    assert.deepEqual(
      result.skipped.map((file) => [file.filename, file.reason]),
      [
        ["assets/logo.png", "missing_patch"],
        ["assets/icon.png", "binary_file"],
        ["src/blank.ts", "missing_patch"],
      ],
    );
  });

  it("redacts tokens, passwords, and private keys", () => {
    const result = preprocessChangedFiles([
      changedFile({
        patch: [
          "@@ -1,1 +1,5 @@",
          "-const key = 'ghp_abcdefghijklmnopqrstuvwxyz123456'",
          "+const password = 'hunter2secret'",
          "+const aws = 'AKIAIOSFODNN7EXAMPLE'",
          "+-----BEGIN RSA PRIVATE KEY-----",
          "+abc123secretmaterial",
          "+-----END RSA PRIVATE KEY-----",
        ].join("\n"),
      }),
    ]);

    const text = JSON.stringify(result.files);
    assert.equal(text.includes("ghp_abcdefghijklmnopqrstuvwxyz123456"), false);
    assert.equal(text.includes("hunter2secret"), false);
    assert.equal(text.includes("AKIAIOSFODNN7EXAMPLE"), false);
    assert.equal(text.includes("abc123secretmaterial"), false);
    assert.equal(text.includes("[REDACTED]"), true);
  });

  it("enforces file count, per-file size, and total input size", () => {
    const small = ["@@ -0,0 +1 @@", "+ok"].join("\n");
    const medium = ["@@ -0,0 +1,2 @@", "+hello", "+world"].join("\n");
    const result = preprocessChangedFiles(
      [
        changedFile({ filename: "src/a.ts", status: "added", patch: small }),
        changedFile({
          filename: "src/huge.ts",
          status: "added",
          patch: `@@ -0,0 +1 @@\n+${"x".repeat(50)}`,
        }),
        changedFile({ filename: "src/medium.ts", status: "added", patch: medium }),
        changedFile({ filename: "src/b.ts", status: "added", patch: small }),
        changedFile({ filename: "src/c.ts", status: "added", patch: small }),
      ],
      { maxFiles: 2, maxFileDiffBytes: 40, maxTotalBytes: 10 },
    );

    assert.deepEqual(
      result.files.map((file) => file.filename),
      ["src/a.ts", "src/b.ts"],
    );
    assert.deepEqual(
      result.skipped.map((file) => [file.filename, file.reason]),
      [
        ["src/huge.ts", "file_size_limit"],
        ["src/medium.ts", "total_size_limit"],
        ["src/c.ts", "file_count_limit"],
      ],
    );
    assert.ok(result.inputBytes <= 10);
  });

  it("skips malformed diffs instead of throwing", () => {
    const result = preprocessChangedFiles([
      changedFile({ filename: "src/bad.ts", patch: "this is not a diff" }),
      changedFile({
        filename: "src/short.ts",
        patch: ["@@ -1,2 +1,2 @@", "-only-one"].join("\n"),
      }),
      changedFile({
        filename: "src/good.ts",
        status: "added",
        patch: ["@@ -0,0 +1 @@", "+kept"].join("\n"),
      }),
      changedFile({ filename: "docs/notes.md", status: "copied", patch: "@@ -1 +1 @@\n-a\n+b" }),
    ]);

    assert.deepEqual(
      result.skipped.map((file) => [file.filename, file.reason, file.changeType]),
      [
        ["src/bad.ts", "malformed_patch", "modified"],
        ["src/short.ts", "malformed_patch", "modified"],
        ["docs/notes.md", "unsupported_status", "unsupported"],
      ],
    );
    assert.equal(result.files[0]?.filename, "src/good.ts");
  });
});
