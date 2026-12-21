const HANDLED_ACTIONS = new Set(["opened", "reopened", "synchronize", "closed"]);

export type PullRequestSnapshot = {
  githubId: string;
  number: number;
  title: string;
  description: string | null;
  authorLogin: string;
  headBranch: string;
  baseBranch: string;
  state: "open" | "closed";
  htmlUrl: string;
  headSha: string;
  repositoryGithubId: string;
};

export type ParsedGithubEvent =
  | {
      kind: "pull_request";
      action: string;
      pullRequest: PullRequestSnapshot;
    }
  | { kind: "ignored"; reason: "unsupported_event" | "invalid_payload" };

export function parseGithubEvent(
  event: string | undefined,
  payload: unknown,
): ParsedGithubEvent {
  if (event !== "pull_request") {
    return { kind: "ignored", reason: "unsupported_event" };
  }

  if (typeof payload !== "object" || payload === null) {
    return { kind: "ignored", reason: "invalid_payload" };
  }

  const record = payload as Record<string, unknown>;
  const action = typeof record.action === "string" ? record.action : "";

  if (!HANDLED_ACTIONS.has(action)) {
    return { kind: "ignored", reason: "unsupported_event" };
  }

  const pullRequest = toPullRequest(record.pull_request, record.repository);
  if (!pullRequest) {
    return { kind: "ignored", reason: "invalid_payload" };
  }

  return { kind: "pull_request", action, pullRequest };
}

function toPullRequest(
  pullRequest: unknown,
  repository: unknown,
): PullRequestSnapshot | null {
  if (
    typeof pullRequest !== "object" ||
    pullRequest === null ||
    typeof repository !== "object" ||
    repository === null
  ) {
    return null;
  }

  const pr = pullRequest as Record<string, unknown>;
  const repo = repository as Record<string, unknown>;
  const user = isRecord(pr.user) ? pr.user : null;
  const head = isRecord(pr.head) ? pr.head : null;
  const base = isRecord(pr.base) ? pr.base : null;
  const repositoryGithubId = positiveInteger(repo.id);
  const githubId = positiveInteger(pr.id);
  const number = positiveInteger(pr.number);

  if (
    repositoryGithubId === null ||
    githubId === null ||
    number === null ||
    typeof pr.title !== "string" ||
    pr.title.trim() === "" ||
    !user ||
    typeof user.login !== "string" ||
    user.login.trim() === "" ||
    !head ||
    typeof head.ref !== "string" ||
    head.ref.trim() === "" ||
    typeof head.sha !== "string" ||
    !/^[0-9a-f]{40}$/i.test(head.sha) ||
    !base ||
    typeof base.ref !== "string" ||
    base.ref.trim() === "" ||
    (pr.state !== "open" && pr.state !== "closed") ||
    typeof pr.html_url !== "string" ||
    pr.html_url.trim() === ""
  ) {
    return null;
  }

  return {
    githubId: String(githubId),
    number,
    title: pr.title,
    description: typeof pr.body === "string" ? pr.body : null,
    authorLogin: user.login,
    headBranch: head.ref,
    baseBranch: base.ref,
    state: pr.state,
    htmlUrl: pr.html_url,
    headSha: head.sha,
    repositoryGithubId: String(repositoryGithubId),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function positiveInteger(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    return null;
  }

  return value;
}
