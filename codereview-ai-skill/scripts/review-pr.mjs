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

function printHelp() {
  console.log(`Usage:
  node scripts/review-pr.mjs --pr-id <pullRequestId>
  node scripts/review-pr.mjs --pr-url <url>
  node scripts/review-pr.mjs --owner <owner> --repo <repo> --number <n>

Environment:
  CODEREVIEW_API_URL      CodeReview AI backend base URL
  CODEREVIEW_AGENT_TOKEN  Scoped Agent API token (requires 'review' scope)`);
}

async function callApi(apiUrl, token, path, body) {
  const response = await fetch(`${apiUrl}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body ?? {}),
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
      "pr-id": { type: "string" },
      "pr-url": { type: "string" },
      owner: { type: "string" },
      repo: { type: "string" },
      number: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    printHelp();
    return;
  }

  const { apiUrl, token } = getConfig();
  let pullRequestId = values["pr-id"]?.trim();

  if (!pullRequestId) {
    let resolveBody;
    if (values["pr-url"]) {
      resolveBody = { prUrl: values["pr-url"], includeFiles: false };
    } else if (values.owner && values.repo && values.number) {
      const num = Number(values.number);
      if (!Number.isSafeInteger(num) || num <= 0) {
        throw new Error("--number must be a positive integer");
      }
      resolveBody = {
        owner: values.owner,
        repo: values.repo,
        number: num,
        includeFiles: false,
      };
    } else {
      throw new Error(
        "Provide --pr-id, --pr-url, or --owner/--repo/--number (see --help)",
      );
    }

    const resolved = await callApi(
      apiUrl,
      token,
      "/api/agent/pull-requests/resolve",
      resolveBody,
    );
    pullRequestId = resolved?.pullRequest?.id;
    if (!pullRequestId) {
      throw new Error("Backend did not return a pullRequest.id");
    }
  }

  const reviewResult = await callApi(
    apiUrl,
    token,
    `/api/agent/pull-requests/${encodeURIComponent(pullRequestId)}/review`,
    {},
  );
  console.log(JSON.stringify(reviewResult, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
