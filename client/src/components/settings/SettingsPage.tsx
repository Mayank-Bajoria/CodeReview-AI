import { useEffect, useState, type FormEvent } from "react";
import {
  fetchSettings,
  githubSignInUrl,
  updateReviewPreferences,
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

  useEffect(() => {
    if (!signedIn) {
      setSettings(null);
      setStatus("idle");
      setErrorMessage("");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setErrorMessage("");
    setSaveMessage("");
    setSaveError("");

    void fetchSettings()
      .then((data) => {
        if (cancelled) return;
        setSettings(data);
        setPreferences(data.preferences);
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
    </div>
  );
}
