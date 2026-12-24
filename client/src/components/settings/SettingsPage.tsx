import { useEffect, useState, type FormEvent } from "react";
import {
  createAgentToken,
  fetchAgentTokens,
  fetchSettings,
  githubSignInUrl,
  revokeAgentToken,
  updateReviewPreferences,
  type AgentTokenScope,
  type AgentTokenSummary,
  type ReviewPreferences,
  type RuleSeverity,
  type SettingsData,
} from "../../auth/github.ts";

type SettingsPageProps = {
  signedIn: boolean;
  onSignOut: () => void;
};

const SEVERITIES: { value: RuleSeverity; label: string }[] = [
  { value: "INFO", label: "Info and above (all findings)" },
  { value: "LOW", label: "Low and above" },
  { value: "MEDIUM", label: "Medium and above" },
  { value: "HIGH", label: "High and above" },
  { value: "CRITICAL", label: "Critical only" },
];

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function SettingsPage({ signedIn, onSignOut }: SettingsPageProps) {
  const [settings, setSettings] = useState<SettingsData | null>(null);
  const [preferences, setPreferences] = useState<ReviewPreferences>({
    autoReviewOnWebhook: true,
    minSeverity: "INFO",
    includeCustomRules: true,
  });
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");

  const [tokens, setTokens] = useState<AgentTokenSummary[]>([]);
  const [tokenName, setTokenName] = useState("");
  const [allowPublishScope, setAllowPublishScope] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [creatingToken, setCreatingToken] = useState(false);
  const [tokenError, setTokenError] = useState("");
  const [createdRawToken, setCreatedRawToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    if (!signedIn) {
      setSettings(null);
      setTokens([]);
      setCreatedRawToken(null);
      setStatus("idle");
      setErrorMessage("");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setErrorMessage("");
    setSaveMessage("");
    setSaveError("");
    setTokenError("");

    void Promise.all([fetchSettings(), fetchAgentTokens()])
      .then(([data, agentTokens]) => {
        if (cancelled) return;
        setSettings(data);
        setPreferences(data.preferences);
        setTokens(agentTokens);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Could not load settings",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  async function handleSavePreferences(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveMessage("");
    setSaveError("");

    try {
      const updated = await updateReviewPreferences(preferences);
      setPreferences(updated);
      setSettings((current) =>
        current ? { ...current, preferences: updated } : current,
      );
      setSaveMessage("Review preferences saved.");
    } catch (err: unknown) {
      setSaveError(
        err instanceof Error
          ? err.message
          : "Could not save review preferences",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateToken(event: FormEvent) {
    event.preventDefault();
    if (creatingToken) return;
    setCreatingToken(true);
    setTokenError("");
    setCreatedRawToken(null);
    setCopiedToken(false);

    const scopes: AgentTokenScope[] = allowPublishScope
      ? ["review", "publish"]
      : ["review"];

    try {
      const created = await createAgentToken({
        name: tokenName.trim(),
        scopes,
        expiresInDays,
      });
      setTokens((current) => [created.token, ...current]);
      setCreatedRawToken(created.rawToken);
      setTokenName("");
      setAllowPublishScope(false);
    } catch (err: unknown) {
      setTokenError(
        err instanceof Error ? err.message : "Could not create agent token",
      );
    } finally {
      setCreatingToken(false);
    }
  }

  async function handleCopyToken() {
    if (!createdRawToken) return;
    try {
      await navigator.clipboard.writeText(createdRawToken);
      setCopiedToken(true);
    } catch {
      setTokenError("Could not copy token to clipboard");
    }
  }

  async function handleRevokeToken(id: string) {
    if (revokingId) return;
    setRevokingId(id);
    setTokenError("");

    try {
      await revokeAgentToken(id);
      const nowIso = new Date().toISOString();
      setTokens((current) =>
        current.map((token) =>
          token.id === id ? { ...token, revokedAt: nowIso } : token,
        ),
      );
    } catch (err: unknown) {
      setTokenError(
        err instanceof Error ? err.message : "Could not revoke agent token",
      );
    } finally {
      setRevokingId(null);
    }
  }

  if (!signedIn) {
    return (
      <section className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
        <h2 className="text-xl font-medium tracking-tight text-zinc-50">
          Settings
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">
          Sign in with GitHub to view your account, GitHub connection, review
          preferences, and AI provider configuration.
        </p>
        <a
          href={githubSignInUrl}
          className="mt-6 inline-flex rounded-lg bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-white"
        >
          Sign in with GitHub
        </a>
      </section>
    );
  }

  if (status === "loading" || status === "idle") {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight text-zinc-50">
          Workspace settings
        </h2>
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]"
            />
          ))}
        </div>
      </div>
    );
  }

  if (status === "error" || !settings) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-medium tracking-tight text-zinc-50">
          Settings
        </h2>
        <p className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
          {errorMessage || "Could not load settings"}
        </p>
      </div>
    );
  }

  const { account, githubConnection, aiProvider } = settings;
  const initials = account.login.slice(0, 2).toUpperCase();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-medium tracking-tight text-zinc-50">
          Workspace settings
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          Manage your account session, GitHub connection, and default review
          behavior.
        </p>
      </div>

      {/* 1. Account Settings */}
      <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {account.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt={account.login}
                className="size-12 rounded-full border border-zinc-700 object-cover"
              />
            ) : (
              <span className="grid size-12 place-items-center rounded-full bg-zinc-800 text-sm font-medium text-zinc-100">
                {initials}
              </span>
            )}
            <div>
              <h3 className="text-base font-medium text-zinc-50">
                {account.name ?? account.login}
              </h3>
              <p className="text-sm text-zinc-400">@{account.login}</p>
              {account.email ? (
                <p className="text-xs text-zinc-500">{account.email}</p>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="rounded-lg border border-zinc-700 px-3.5 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800"
          >
            Sign out
          </button>
        </div>
        <p className="mt-4 text-xs text-zinc-500">
          Account profile details are synced from your GitHub profile and are
          read-only.
        </p>
      </section>

      {/* 2. GitHub Connection */}
      <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-medium text-zinc-50">
                GitHub connection
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  githubConnection.connected
                    ? "bg-emerald-400/10 text-emerald-300"
                    : "bg-rose-400/10 text-rose-300"
                }`}
              >
                {githubConnection.connected ? "Connected" : "Disconnected"}
              </span>
            </div>
            <p className="mt-1 text-sm text-zinc-400">
              Signed in as{" "}
              <span className="font-mono text-zinc-200">
                @{githubConnection.login}
              </span>{" "}
              with {githubConnection.connectedRepositories} connected{" "}
              {githubConnection.connectedRepositories === 1
                ? "repository"
                : "repositories"}
              .
            </p>
          </div>
          <a
            href={githubSignInUrl}
            className="rounded-lg border border-zinc-700 px-3.5 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800"
          >
            Reconnect GitHub
          </a>
        </div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 px-3 py-2.5">
            <dt className="text-xs text-zinc-500">Granted OAuth scopes</dt>
            <dd className="mt-1 font-mono text-xs text-zinc-200">
              {githubConnection.scope ?? "—"}
            </dd>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 px-3 py-2.5">
            <dt className="text-xs text-zinc-500">Last token refresh</dt>
            <dd className="mt-1 text-xs text-zinc-200">
              {formatDate(githubConnection.updatedAt)}
            </dd>
          </div>
        </dl>
      </section>

      {/* 3. Review Preferences */}
      <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30">
        <h3 className="text-base font-medium text-zinc-50">
          Review preferences
        </h3>
        <p className="mt-1 text-sm text-zinc-500">
          Configure default review behavior applied to your pull request
          reviews.
        </p>

        <form
          onSubmit={(e) => void handleSavePreferences(e)}
          className="mt-5 space-y-4"
        >
          <label htmlFor="settings-min-severity" className="block max-w-sm space-y-1.5">
            <span className="text-xs font-medium text-zinc-400">
              Minimum finding severity
            </span>
            <select
              id="settings-min-severity"
              name="minSeverity"
              value={preferences.minSeverity}
              onChange={(e) =>
                setPreferences((cur) => ({
                  ...cur,
                  minSeverity: e.target.value as RuleSeverity,
                }))
              }
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
            >
              {SEVERITIES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label htmlFor="settings-auto-review" className="flex items-start gap-3">
            <input
              id="settings-auto-review"
              name="autoReviewOnWebhook"
              type="checkbox"
              checked={preferences.autoReviewOnWebhook}
              onChange={(e) =>
                setPreferences((cur) => ({
                  ...cur,
                  autoReviewOnWebhook: e.target.checked,
                }))
              }
              className="mt-1 size-4 rounded border-zinc-700 bg-zinc-950 accent-cyan-400"
            />
            <span>
              <span className="block text-sm font-medium text-zinc-200">
                Automatic PR reviews on GitHub webhooks
              </span>
              <span className="block text-xs text-zinc-500">
                Automatically run a review when a pull request is opened,
                reopened, or updated.
              </span>
            </span>
          </label>

          <label htmlFor="settings-include-custom-rules" className="flex items-start gap-3">
            <input
              id="settings-include-custom-rules"
              name="includeCustomRules"
              type="checkbox"
              checked={preferences.includeCustomRules}
              onChange={(e) =>
                setPreferences((cur) => ({
                  ...cur,
                  includeCustomRules: e.target.checked,
                }))
              }
              className="mt-1 size-4 rounded border-zinc-700 bg-zinc-950 accent-cyan-400"
            />
            <span>
              <span className="block text-sm font-medium text-zinc-200">
                Include enabled custom rules
              </span>
              <span className="block text-xs text-zinc-500">
                Evaluate your enabled custom rules alongside the configured
                analysis provider.
              </span>
            </span>
          </label>

          {saveError ? (
            <p className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-2.5 text-sm text-rose-100">
              {saveError}
            </p>
          ) : null}
          {saveMessage ? (
            <p className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-4 py-2.5 text-sm text-emerald-100">
              {saveMessage}
            </p>
          ) : null}

          <div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-white disabled:cursor-default disabled:bg-zinc-800 disabled:text-zinc-400"
            >
              {saving ? "Saving…" : "Save preferences"}
            </button>
          </div>
        </form>
      </section>

      {/* 4. AI Provider (read-only) */}
      <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-medium text-zinc-50">AI provider</h3>
          <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/25">
            {aiProvider.statusLabel}
          </span>
        </div>
        <p className="mt-2 text-sm text-zinc-300">{aiProvider.description}</p>
        <p className="mt-2 text-xs text-zinc-500">
          Provider:{" "}
          <span className="font-mono text-zinc-300">{aiProvider.provider}</span>
          {aiProvider.model ? (
            <>
              {" "}
              · Model:{" "}
              <span className="font-mono text-zinc-300">
                {aiProvider.model}
              </span>
            </>
          ) : null}{" "}
          · Configured via server environment variables (read-only).
        </p>
      </section>

      {/* 5. Agent API Tokens */}
      <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30">
        <div>
          <h3 className="text-base font-medium text-zinc-50">
            Agent API tokens
          </h3>
          <p className="mt-1 text-sm text-zinc-500">
            Create scoped tokens for external AI coding agents (Claude Code,
            Codex, Cursor) without exposing your GitHub credentials.
          </p>
        </div>

        <form
          onSubmit={(e) => void handleCreateToken(e)}
          className="mt-5 space-y-4 rounded-lg border border-white/[0.06] bg-black/25 p-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor="agent-token-name" className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                Token label
              </span>
              <input
                id="agent-token-name"
                name="agentTokenName"
                required
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder="Claude Code — MacBook"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500/40"
              />
            </label>

            <label htmlFor="agent-token-expiry" className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                Expiration
              </span>
              <select
                id="agent-token-expiry"
                name="agentTokenExpiry"
                value={expiresInDays}
                onChange={(e) => setExpiresInDays(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500/40"
              >
                <option value={7}>7 days</option>
                <option value={30}>30 days</option>
                <option value={90}>90 days</option>
                <option value={365}>365 days</option>
              </select>
            </label>
          </div>

          <label
            htmlFor="agent-token-publish-scope"
            className="flex items-start gap-3"
          >
            <input
              id="agent-token-publish-scope"
              name="agentTokenPublishScope"
              type="checkbox"
              checked={allowPublishScope}
              onChange={(e) => setAllowPublishScope(e.target.checked)}
              className="mt-1 size-4 rounded border-zinc-700 bg-zinc-950 accent-emerald-400"
            />
            <span>
              <span className="block text-sm font-medium text-zinc-200">
                Allow publishing inline comments (publish scope)
              </span>
              <span className="block text-xs text-zinc-500">
                All tokens include the review scope. Enable publish only if you
                want the agent to post user-approved comments to GitHub.
              </span>
            </span>
          </label>

          <div>
            <button
              type="submit"
              disabled={creatingToken}
              className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-white disabled:cursor-default disabled:bg-zinc-800 disabled:text-zinc-400"
            >
              {creatingToken ? "Generating…" : "Generate token"}
            </button>
          </div>
        </form>

        {tokenError ? (
          <p className="mt-4 rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-2.5 text-sm text-rose-100">
            {tokenError}
          </p>
        ) : null}

        {createdRawToken ? (
          <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4">
            <p className="text-xs font-medium text-emerald-200">
              Copy this token now — it will not be shown again.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="flex-1 overflow-x-auto rounded bg-zinc-950 px-3 py-2 font-mono text-xs text-emerald-300">
                {createdRawToken}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyToken()}
                className="rounded-lg border border-emerald-400/30 bg-emerald-500/20 px-3 py-2 text-xs font-medium text-emerald-100 hover:bg-emerald-500/30"
              >
                {copiedToken ? "Copied" : "Copy token"}
              </button>
              <button
                type="button"
                onClick={() => setCreatedRawToken(null)}
                className="text-xs text-zinc-400 hover:text-zinc-200"
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        {tokens.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-white/[0.08] px-4 py-6 text-center text-sm text-zinc-500">
            No agent tokens created yet.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-white/[0.06] overflow-hidden rounded-lg border border-white/[0.06]">
            {tokens.map((token) => {
              const isRevoked = token.revokedAt !== null;
              const isExpired =
                !isRevoked && new Date(token.expiresAt).getTime() <= Date.now();
              const statusLabel = isRevoked
                ? "Revoked"
                : isExpired
                  ? "Expired"
                  : "Active";
              const statusStyle = isRevoked
                ? "bg-rose-500/10 text-rose-300 ring-rose-500/25"
                : isExpired
                  ? "bg-amber-500/10 text-amber-200 ring-amber-500/25"
                  : "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25";

              return (
                <li
                  key={token.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-zinc-100">
                        {token.name}
                      </span>
                      <code className="rounded bg-black/40 px-1.5 py-0.5 font-mono text-xs text-zinc-400">
                        {token.prefix}…
                      </code>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${statusStyle}`}
                      >
                        {statusLabel}
                      </span>
                      {token.scopes.map((scope) => (
                        <span
                          key={scope}
                          className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[11px] text-zinc-300"
                        >
                          {scope}
                        </span>
                      ))}
                    </div>
                    <p className="text-xs text-zinc-500">
                      Created {formatDate(token.createdAt)} · Expires{" "}
                      {formatDate(token.expiresAt)} · Last used{" "}
                      {token.lastUsedAt ? formatDate(token.lastUsedAt) : "Never"}
                    </p>
                  </div>
                  {!isRevoked ? (
                    <button
                      type="button"
                      disabled={revokingId === token.id}
                      onClick={() => void handleRevokeToken(token.id)}
                      className="rounded-lg border border-rose-400/30 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-400/10 disabled:opacity-50"
                    >
                      {revokingId === token.id ? "Revoking…" : "Revoke"}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
