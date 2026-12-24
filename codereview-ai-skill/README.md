# CodeReview AI Agent Skill

A standalone, zero-dependency skill package for AI coding agents (Claude Code, Codex, Cursor, and Agensi-compatible runners) that connects to your **CodeReview AI** backend via scoped Agent API tokens.

## Features

- Resolve GitHub Pull Requests (`https://github.com/<owner>/<repo>/pull/<number>` or `--owner/--repo/--number`)
- Trigger static-analysis + custom-rule PR reviews on the CodeReview AI backend
- Present structured findings with severity, category, file path, line range, and suggested fixes
- Enforce a two-step, server-verified human approval flow (`prepare-publish` + `confirmationCode`) before posting inline `COMMENT` reviews on GitHub
- Keep GitHub OAuth tokens, encryption keys, and database credentials strictly on the backend

## Directory Structure

```text
codereview-ai-skill/
├── SKILL.md
├── README.md
├── references/
│   ├── review-guidelines.md
│   ├── severity-rules.md
│   └── publishing-guidelines.md
└── scripts/
    ├── fetch-pr.mjs
    ├── review-pr.mjs
    └── publish-comments.mjs
```

## Prerequisites

- **Node.js 18+** (uses built-in `fetch`, `node:util` `parseArgs`, and `node:process` — zero `npm install` required)
- A running **CodeReview AI** backend
- A signed-in GitHub account in CodeReview AI with repository access

## Configuration

1. Open CodeReview AI in your browser and go to **Settings -> Agent API tokens**.
2. Create a token:
   - Choose `review` scope only if you want read/analyze access without GitHub publishing.
   - Check `publish` scope if you also want to publish human-approved inline comments.
   - Choose an expiration window (`7`, `30`, `90`, or `365` days).
3. Copy the one-time raw token (`crai_...`) and export these environment variables in your agent environment:

```bash
export CODEREVIEW_API_URL="https://your-codereview-backend.example.com"
export CODEREVIEW_AGENT_TOKEN="crai_your_token_here"
```

Never commit `.env` files or paste raw tokens into skill files or prompts.

## Usage Examples

### 1. Resolve a Pull Request

```bash
node scripts/fetch-pr.mjs --pr-url "https://github.com/owner/repo/pull/123"
# Or with explicit owner/repo/number and preprocessed diff files:
node scripts/fetch-pr.mjs --owner owner --repo repo --number 123 --include-files
```

### 2. Run a Review

```bash
node scripts/review-pr.mjs --pr-id "cm..."
# Or resolve + review in one command:
node scripts/review-pr.mjs --pr-url "https://github.com/owner/repo/pull/123"
```

### 3. Prepare & Publish Approved Comments

Step A — Prepare a short-lived (5-minute) approval challenge:

```bash
node scripts/publish-comments.mjs --prepare \
  --pr-id "cm..." \
  --review-id "cm..." \
  --finding-ids "finding1,finding2"
```

Step B — After the human explicitly confirms the `confirmationCode` and selected findings:

```bash
node scripts/publish-comments.mjs --publish \
  --pr-id "cm..." \
  --review-id "cm..." \
  --approval-id "cm..." \
  --confirmation-code "CONFIRM-1A2B3C4D" \
  --finding-ids "finding1,finding2"
```

## Limitations

- **Rate limit:** Agent API tokens are rate-limited to **60 requests per minute** per token (fixed window). Exceeding the limit returns HTTP `429` with a `Retry-After` header.
- **Approval TTL:** Prepared publish approvals expire after **5 minutes** and are single-use.
- **Head commit match:** If new commits are pushed to the PR after the review ran, publishing is rejected (`409`); re-run the review on the new commit first.
- **Line anchoring:** Only findings that map to valid changed lines in the PR diff can be anchored as inline GitHub comments; unmappable findings are skipped and counted in `findingsSkipped`.

## Troubleshooting

| Error | Cause | Resolution |
| :--- | :--- | :--- |
| `401 Agent bearer token required` / `Invalid or expired agent token` | Missing, revoked, or expired `CODEREVIEW_AGENT_TOKEN` | Verify `CODEREVIEW_AGENT_TOKEN` or generate a new token in **Settings -> Agent API tokens**. |
| `403 Insufficient token scope: publish required` | Token was created with `review` scope only | Create a new token with `publish` scope enabled. |
| `400 prUrl must be a clean https://github.com/<owner>/<repo>/pull/<number> URL` | Malformed PR URL, query params, or unsupported host | Pass a clean `https://github.com/<owner>/<repo>/pull/<number>` URL or `--owner/--repo/--number`. |
| `409` on review | Review for this commit is already `PENDING` or `PROCESSING` | Wait a few seconds and retry `review-pr.mjs`. |
| `409` on publish | Review already published or PR head commit changed | Check existing GitHub review or re-run `review-pr.mjs` for the latest commit. |
| `422` on publish | Approval expired (>5 min), already used, wrong `confirmationCode`, or no mappable findings | Run `--prepare` again to generate a fresh approval challenge. |
| `429` Rate limit exceeded | More than 60 requests in the current minute | Wait for `Retry-After` seconds before retrying. |
