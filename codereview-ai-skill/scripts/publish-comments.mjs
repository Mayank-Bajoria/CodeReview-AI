#!/usr/bin/env node
import { parseArgs } from "node:util";
import process from "node:process";

function getConfig() {
  const rawUrl = (process.env.CODEREVIEW_API_URL ?? "").trim();
  const token = (process.env.CODEREVIEW_AGENT_TOKEN ?? "").trim();

  if (!rawUrl) {
    throw new Error("CODEREVIEW_API_URL environment variable is required");
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error("CODEREVIEW_API_URL must be a valid http(s) URL");
  }
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error("CODEREVIEW_API_URL must use http or https");
  }
  if (!token) {
    throw new Error("CODEREVIEW_AGENT_TOKEN environment variable is required");
  }

  return {
    apiUrl: rawUrl.replace(/\/+$/, ""),
    token,
  };
}

function parseFindingIds(raw) {
  if (!raw) {
    return undefined;
  }
  const ids = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (ids.length === 0) {
    throw new Error("--finding-ids must contain at least one finding ID");
  }
  return Array.from(new Set(ids));
}

function printHelp() {
  console.log(`Usage:
  1) Prepare short-lived human approval challenge:
     node scripts/publish-comments.mjs --prepare \\
       --pr-id <pullRequestId> \\
       --review-id <reviewId> \\
       [--finding-ids <id1,id2,...>]

  2) Publish after explicit human confirmation:
     node scripts/publish-comments.mjs --publish \\
       --pr-id <pullRequestId> \\
       --review-id <reviewId> \\
       --approval-id <approvalId> \\
       --confirmation-code <CONFIRM-XXXXXXXX> \\
       --finding-ids <id1,id2,...>

Environment:
  CODEREVIEW_API_URL      CodeReview AI backend base URL
  CODEREVIEW_AGENT_TOKEN  Scoped Agent API token (requires 'publish' scope)`);
}

async function callApi(apiUrl, token, path, body) {
  const response = await fetch(`${apiUrl}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const rawBody = await response.text();
  let payload = null;
  if (rawBody.trim() !== "") {
    try {
      payload = JSON.parse(rawBody);
    } catch {
      if (response.ok) {
        throw new Error(
          `HTTP ${response.status}: Expected valid JSON response from server`,
        );
      }
    }
  } else if (response.ok) {
    throw new Error(
      `HTTP ${response.status}: Expected JSON response body, received empty response`,
    );
  }

  if (!response.ok) {
    const retryAfter = response.headers.get("retry-after");
    const msg =
      payload?.error?.message ??
      `Request failed with HTTP ${response.status}`;
    const suffix = retryAfter ? ` (Retry-After: ${retryAfter}s)` : "";
    throw new Error(`HTTP ${response.status}: ${msg}${suffix}`);
  }
  return payload;
}

async function main() {
  const { values } = parseArgs({
    options: {
      prepare: { type: "boolean", default: false },
      publish: { type: "boolean", default: false },
      "pr-id": { type: "string" },
      "review-id": { type: "string" },
      "finding-ids": { type: "string" },
      "approval-id": { type: "string" },
      "confirmation-code": { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    printHelp();
    return;
  }

  if (values.prepare === values.publish) {
    throw new Error("Specify exactly one of --prepare or --publish (see --help)");
  }

  const prId = values["pr-id"]?.trim();
  const reviewId = values["review-id"]?.trim();
  if (!prId || !reviewId) {
    throw new Error("--pr-id and --review-id are required");
  }

  const { apiUrl, token } = getConfig();
  const basePath = `/api/agent/pull-requests/${encodeURIComponent(
    prId,
  )}/reviews/${encodeURIComponent(reviewId)}`;

  if (values.prepare) {
    const findingIds = parseFindingIds(values["finding-ids"]);
    const body = findingIds ? { findingIds } : {};
    const result = await callApi(
      apiUrl,
      token,
      `${basePath}/prepare-publish`,
      body,
    );
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const approvalId = values["approval-id"]?.trim();
  const confirmationCode = values["confirmation-code"]?.trim();
  const findingIds = parseFindingIds(values["finding-ids"]);
  if (!approvalId || !confirmationCode || !findingIds) {
    throw new Error(
      "--approval-id, --confirmation-code, and --finding-ids are required for --publish",
    );
  }

  const result = await callApi(apiUrl, token, `${basePath}/publish`, {
    approvalId,
    confirmationCode,
    findingIds,
  });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
