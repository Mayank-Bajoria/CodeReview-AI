import "dotenv/config";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { signGithubBody } from "../src/webhooks/signature.js";

const secret = process.env.GITHUB_WEBHOOK_SECRET?.trim() ?? "";

if (secret.length < 16) {
  console.error("Set GITHUB_WEBHOOK_SECRET in server/.env before sending a sample webhook.");
  process.exit(1);
}

const fixture = JSON.parse(
  await readFile(new URL("./fixtures/pull-request-opened.json", import.meta.url), "utf8"),
) as {
  repository: { id: number };
  action: string;
};

const repositoryId = process.env.SAMPLE_REPOSITORY_GITHUB_ID?.trim();
if (repositoryId) {
  fixture.repository.id = Number(repositoryId);
}

const action = process.argv[2];
if (action) {
  fixture.action = action;
}

const body = Buffer.from(JSON.stringify(fixture));
const deliveryId = randomUUID();
const response = await fetch("http://127.0.0.1:3000/api/webhooks/github", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-GitHub-Event": "pull_request",
    "X-GitHub-Delivery": deliveryId,
    "X-Hub-Signature-256": signGithubBody(body, secret),
    "User-Agent": "CodeReview-AI-Sample",
  },
  body,
});

console.log("delivery", deliveryId);
console.log("status", response.status);
console.log(await response.text());
