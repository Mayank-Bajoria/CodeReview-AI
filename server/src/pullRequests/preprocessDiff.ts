export type ChangedFileInput = {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
  previousFilename: string | null;
};

export type PreprocessLimits = {
  maxFiles: number;
  maxFileDiffBytes: number;
  maxTotalBytes: number;
};

export const defaultPreprocessLimits: PreprocessLimits = {
  maxFiles: 50,
  maxFileDiffBytes: 100_000,
  maxTotalBytes: 400_000,
};

export type ChangeType = "added" | "modified" | "deleted" | "renamed" | "unsupported";

export type DiffLine = {
  type: "context" | "addition" | "deletion";
  text: string;
  newLineNumber: number | null;
  oldLineNumber: number | null;
};

export type DiffHunk = {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
};

export type PreprocessedFile = {
  filename: string;
  previousFilename: string | null;
  changeType: Exclude<ChangeType, "unsupported">;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
};

export type SkipReason =
  | "missing_patch"
  | "binary_file"
  | "unsupported_status"
  | "file_count_limit"
  | "file_size_limit"
  | "total_size_limit"
  | "malformed_patch";

export type SkippedFile = {
  filename: string;
  previousFilename: string | null;
  changeType: ChangeType;
  additions: number;
  deletions: number;
  reason: SkipReason;
};

export type PreprocessResult = {
  files: PreprocessedFile[];
  skipped: SkippedFile[];
  inputBytes: number;
};

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const INLINE_SECRET =
  /\b(?:AKIA[0-9A-Z]{16}|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b|(?:\bBearer\s+[A-Za-z0-9\-._~+/]{10,}=*)|\b(?:api[_-]?key|secret|token|password|passwd|pwd)\b\s*[:=]\s*['"]?[^\s'"]{6,}/gi;

export function preprocessChangedFiles(
  files: ChangedFileInput[],
  limits: Partial<PreprocessLimits> = {},
): PreprocessResult {
  const resolved = { ...defaultPreprocessLimits, ...limits };
  const included: PreprocessedFile[] = [];
  const skipped: SkippedFile[] = [];
  let inputBytes = 0;

  for (const file of files) {
    const changeType = changeTypeFor(file.status);
    const base = {
      filename: file.filename,
      previousFilename: file.previousFilename,
      additions: file.additions,
      deletions: file.deletions,
    };

    if (changeType === "unsupported") {
      skipped.push({ ...base, changeType, reason: "unsupported_status" });
      continue;
    }

    if (file.patch === null || file.patch.trim() === "") {
      skipped.push({ ...base, changeType, reason: "missing_patch" });
      continue;
    }

    if (isBinaryPatch(file.patch)) {
      skipped.push({ ...base, changeType, reason: "binary_file" });
      continue;
    }

    if (included.length >= resolved.maxFiles) {
      skipped.push({ ...base, changeType, reason: "file_count_limit" });
      continue;
    }

    if (byteLength(file.patch) > resolved.maxFileDiffBytes) {
      skipped.push({ ...base, changeType, reason: "file_size_limit" });
      continue;
    }

    const parsed = parsePatch(file.patch);
    if (parsed === null) {
      skipped.push({ ...base, changeType, reason: "malformed_patch" });
      continue;
    }

    const fileBytes = hunkBytes(parsed);
    if (inputBytes + fileBytes > resolved.maxTotalBytes) {
      skipped.push({ ...base, changeType, reason: "total_size_limit" });
      continue;
    }

    inputBytes += fileBytes;
    included.push({
      ...base,
      changeType,
      hunks: parsed,
    });
  }

  return { files: included, skipped, inputBytes };
}

function changeTypeFor(status: string): ChangeType {
  switch (status) {
    case "added":
      return "added";
    case "modified":
      return "modified";
    case "removed":
    case "deleted":
      return "deleted";
    case "renamed":
      return "renamed";
    default:
      return "unsupported";
  }
}

function isBinaryPatch(patch: string): boolean {
  return /^Binary files /m.test(patch) && !patch.includes("@@");
}

function parsePatch(patch: string): DiffHunk[] | null {
  const lines = patch.replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") {
    lines.pop();
  }

  let index = 0;
  while (index < lines.length && isPreamble(lines[index] ?? "")) {
    index += 1;
  }

  if (index >= lines.length || !HUNK_HEADER.test(lines[index] ?? "")) {
    return null;
  }

  const hunks: DiffHunk[] = [];
  let insidePrivateKey = false;

  while (index < lines.length) {
    const header = lines[index] ?? "";
    const match = header.match(HUNK_HEADER);
    if (!match) {
      return null;
    }

    const oldStart = Number(match[1]);
    const oldLines = match[2] === undefined ? 1 : Number(match[2]);
    const newStart = Number(match[3]);
    const newLines = match[4] === undefined ? 1 : Number(match[4]);
    index += 1;

    let oldLine = oldStart;
    let newLine = newStart;
    let oldSeen = 0;
    let newSeen = 0;
    const parsedLines: DiffLine[] = [];

    while (index < lines.length && !(lines[index] ?? "").startsWith("@@")) {
      const raw = lines[index] ?? "";
      index += 1;
      if (raw.startsWith("\\")) {
        continue;
      }

      const prefix = raw[0];
      const redacted = redactLine(raw.slice(1), insidePrivateKey);
      insidePrivateKey = redacted.insidePrivateKey;

      if (prefix === "+") {
        parsedLines.push({
          type: "addition",
          text: redacted.text,
          newLineNumber: newLine,
          oldLineNumber: null,
        });
        newLine += 1;
        newSeen += 1;
      } else if (prefix === "-") {
        parsedLines.push({
          type: "deletion",
          text: redacted.text,
          newLineNumber: null,
          oldLineNumber: oldLine,
        });
        oldLine += 1;
        oldSeen += 1;
      } else if (prefix === " ") {
        parsedLines.push({
          type: "context",
          text: redacted.text,
          newLineNumber: newLine,
          oldLineNumber: oldLine,
        });
        oldLine += 1;
        newLine += 1;
        oldSeen += 1;
        newSeen += 1;
      } else {
        return null;
      }
    }

    if (oldSeen !== oldLines || newSeen !== newLines) {
      return null;
    }

    hunks.push({
      header,
      oldStart,
      oldLines,
      newStart,
      newLines,
      lines: parsedLines,
    });
  }

  return hunks;
}

function isPreamble(line: string): boolean {
  return (
    line.startsWith("diff --git ") ||
    line.startsWith("index ") ||
    line.startsWith("--- ") ||
    line.startsWith("+++ ") ||
    line.startsWith("new file mode ") ||
    line.startsWith("deleted file mode ") ||
    line.startsWith("old mode ") ||
    line.startsWith("new mode ") ||
    line.startsWith("similarity index ") ||
    line.startsWith("rename from ") ||
    line.startsWith("rename to ")
  );
}

function redactLine(
  text: string,
  insidePrivateKey: boolean,
): { text: string; insidePrivateKey: boolean } {
  const startsKey = text.includes("BEGIN ") && text.includes("PRIVATE KEY");
  const endsKey = text.includes("END ") && text.includes("PRIVATE KEY");

  if (insidePrivateKey || startsKey) {
    return { text: "[REDACTED]", insidePrivateKey: !endsKey };
  }

  INLINE_SECRET.lastIndex = 0;
  return { text: text.replace(INLINE_SECRET, "[REDACTED]"), insidePrivateKey: false };
}

function hunkBytes(hunks: DiffHunk[]): number {
  let total = 0;
  for (const hunk of hunks) {
    for (const line of hunk.lines) {
      total += byteLength(line.text) + 1;
    }
  }
  return total;
}

function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}
