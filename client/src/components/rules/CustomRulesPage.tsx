import { useEffect, useState, type FormEvent } from "react";
import {
  createCustomRule,
  deleteCustomRule,
  fetchCustomRules,
  githubSignInUrl,
  updateCustomRule,
  type CustomRule,
  type RuleCategory,
  type RuleSeverity,
} from "../../auth/github.ts";

type CustomRulesPageProps = {
  signedIn: boolean;
};

const CATEGORIES: RuleCategory[] = [
  "MAINTAINABILITY",
  "SECURITY",
  "BUG",
  "PERFORMANCE",
  "TESTING",
];

const SEVERITIES: RuleSeverity[] = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
];

type RuleFormState = {
  name: string;
  description: string;
  pattern: string;
  filePattern: string;
  repositoryId: string;
  category: RuleCategory;
  severity: RuleSeverity;
  suggestedFix: string;
};

const EMPTY_FORM: RuleFormState = {
  name: "",
  description: "",
  pattern: "",
  filePattern: "",
  repositoryId: "",
  category: "MAINTAINABILITY",
  severity: "MEDIUM",
  suggestedFix: "",
};

function severityBadgeClass(severity: RuleSeverity): string {
  if (severity === "CRITICAL" || severity === "HIGH") {
    return "bg-rose-400/10 text-rose-300 ring-rose-400/25";
  }
  if (severity === "MEDIUM") {
    return "bg-amber-400/10 text-amber-200 ring-amber-400/25";
  }
  if (severity === "LOW") {
    return "bg-cyan-400/10 text-cyan-200 ring-cyan-400/25";
  }
  return "bg-zinc-800 text-zinc-300 ring-zinc-700";
}

export function CustomRulesPage({ signedIn }: CustomRulesPageProps) {
  const [rules, setRules] = useState<CustomRule[]>([]);
  const [repositories, setRepositories] = useState<
    { id: string; fullName: string }[]
  >([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState("");
  const [actionError, setActionError] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RuleFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!signedIn) {
      setRules([]);
      setRepositories([]);
      setStatus("idle");
      setErrorMessage("");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setErrorMessage("");

    void fetchCustomRules()
      .then((result) => {
        if (cancelled) return;
        setRules(result.rules);
        setRepositories(result.repositories);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Could not load custom rules",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  function openCreateForm() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setActionError("");
    setShowForm(true);
  }

  function openEditForm(rule: CustomRule) {
    setEditingId(rule.id);
    setForm({
      name: rule.name,
      description: rule.description,
      pattern: rule.pattern,
      filePattern: rule.filePattern ?? "",
      repositoryId: rule.repositoryId ?? "",
      category: rule.category,
      severity: rule.severity,
      suggestedFix: rule.suggestedFix ?? "",
    });
    setActionError("");
    setShowForm(true);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setActionError("");

    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      pattern: form.pattern.trim(),
      filePattern: form.filePattern.trim() || null,
      repositoryId: form.repositoryId || null,
      category: form.category,
      severity: form.severity,
      suggestedFix: form.suggestedFix.trim() || null,
    };

    try {
      if (editingId) {
        const updated = await updateCustomRule(editingId, payload);
        setRules((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
      } else {
        const created = await createCustomRule(payload);
        setRules((current) => [created, ...current]);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Could not save custom rule",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(rule: CustomRule) {
    if (togglingId) return;
    setTogglingId(rule.id);
    setActionError("");

    try {
      const updated = await updateCustomRule(rule.id, {
        enabled: !rule.enabled,
      });
      setRules((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Could not update custom rule",
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setActionError("");

    try {
      await deleteCustomRule(id);
      setRules((current) => current.filter((item) => item.id !== id));
      setConfirmDeleteId(null);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error ? err.message : "Could not delete custom rule",
      );
    } finally {
      setDeletingId(null);
    }
  }

  if (!signedIn) {
    return (
      <section className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
        <h2 className="text-xl font-medium tracking-tight text-zinc-50">
          Custom rules
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">
          Sign in with GitHub to configure pattern-based review rules for your
          connected repositories.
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium tracking-tight text-zinc-50">
            Custom review rules
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Enabled rules run automatically during pull request reviews on added
            lines.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateForm}
          className="rounded-lg bg-zinc-100 px-3.5 py-2 text-sm font-medium text-zinc-950 hover:bg-white"
        >
          New rule
        </button>
      </div>

      {actionError ? (
        <p className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
          {actionError}
        </p>
      ) : null}

      {showForm ? (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 rounded-xl border border-white/[0.08] bg-[#11141B] p-5 shadow-sm shadow-black/30"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-medium text-zinc-50">
              {editingId ? "Edit custom rule" : "Create custom rule"}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="text-xs text-zinc-400 hover:text-zinc-200"
            >
              Cancel
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor="rule-name" className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                Rule name
              </span>
              <input
                id="rule-name"
                name="name"
                required
                value={form.name}
                onChange={(e) =>
                  setForm((cur) => ({ ...cur, name: e.target.value }))
                }
                placeholder="Avoid console.log in production"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
              />
            </label>

            <label htmlFor="rule-pattern" className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                Match pattern (substring in added lines)
              </span>
              <input
                id="rule-pattern"
                name="pattern"
                required
                value={form.pattern}
                onChange={(e) =>
                  setForm((cur) => ({ ...cur, pattern: e.target.value }))
                }
                placeholder="console.log"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
              />
            </label>

            <label htmlFor="rule-file-pattern" className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                File filter (optional, e.g. .ts or src/)
              </span>
              <input
                id="rule-file-pattern"
                name="filePattern"
                value={form.filePattern}
                onChange={(e) =>
                  setForm((cur) => ({ ...cur, filePattern: e.target.value }))
                }
                placeholder=".js"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
              />
            </label>

            <label htmlFor="rule-repository" className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                Repository scope
              </span>
              <select
                id="rule-repository"
                name="repositoryId"
                value={form.repositoryId}
                onChange={(e) =>
                  setForm((cur) => ({ ...cur, repositoryId: e.target.value }))
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
              >
                <option value="">All connected repositories</option>
                {repositories.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.fullName}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor="rule-category" className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                Category
              </span>
              <select
                id="rule-category"
                name="category"
                value={form.category}
                onChange={(e) =>
                  setForm((cur) => ({
                    ...cur,
                    category: e.target.value as RuleCategory,
                  }))
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </label>

            <label htmlFor="rule-severity" className="block space-y-1.5">
              <span className="text-xs font-medium text-zinc-400">
                Severity
              </span>
              <select
                id="rule-severity"
                name="severity"
                value={form.severity}
                onChange={(e) =>
                  setForm((cur) => ({
                    ...cur,
                    severity: e.target.value as RuleSeverity,
                  }))
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
              >
                {SEVERITIES.map((severity) => (
                  <option key={severity} value={severity}>
                    {severity}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label htmlFor="rule-description" className="block space-y-1.5">
            <span className="text-xs font-medium text-zinc-400">
              Description
            </span>
            <textarea
              id="rule-description"
              name="description"
              required
              rows={2}
              value={form.description}
              onChange={(e) =>
                setForm((cur) => ({ ...cur, description: e.target.value }))
              }
              placeholder="Explain why this pattern should be flagged during review."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
            />
          </label>

          <label htmlFor="rule-suggested-fix" className="block space-y-1.5">
            <span className="text-xs font-medium text-zinc-400">
              Suggested fix (optional)
            </span>
            <input
              id="rule-suggested-fix"
              name="suggestedFix"
              value={form.suggestedFix}
              onChange={(e) =>
                setForm((cur) => ({ ...cur, suggestedFix: e.target.value }))
              }
              placeholder="Remove debug logging or use the application logger."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-cyan-400/50"
            />
          </label>

          <div className="flex items-center justify-end gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-white disabled:cursor-default disabled:bg-zinc-800 disabled:text-zinc-400"
            >
              {saving
                ? "Saving…"
                : editingId
                  ? "Save changes"
                  : "Create rule"}
            </button>
          </div>
        </form>
      ) : null}

      {status === "loading" || status === "idle" ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]"
            />
          ))}
        </div>
      ) : status === "error" ? (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {errorMessage || "Could not load custom rules"}
        </p>
      ) : rules.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/[0.1] bg-[#11141B]/40 px-5 py-12 text-center text-sm text-zinc-500">
          No custom rules yet. Create a rule to enforce team-specific checks
          during pull request reviews.
        </p>
      ) : (
        <ul className="space-y-3">
          {rules.map((rule) => (
            <li
              key={rule.id}
              className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30 transition-all duration-150 hover:border-white/[0.14]"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-medium text-zinc-50">
                      {rule.name}
                    </h3>
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${severityBadgeClass(
                        rule.severity,
                      )}`}
                    >
                      {rule.severity}
                    </span>
                    <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">
                      {rule.category}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        rule.enabled
                          ? "bg-emerald-400/10 text-emerald-300"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {rule.enabled ? "Enabled" : "Disabled"}
                    </span>
                  </div>
                  <p className="text-sm text-zinc-300">{rule.description}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
                    <span>
                      Pattern:{" "}
                      <code className="rounded bg-zinc-950 px-1.5 py-0.5 font-mono text-cyan-300">
                        {rule.pattern}
                      </code>
                    </span>
                    {rule.filePattern ? (
                      <span>
                        Files:{" "}
                        <code className="rounded bg-zinc-950 px-1.5 py-0.5 font-mono text-zinc-200">
                          {rule.filePattern}
                        </code>
                      </span>
                    ) : null}
                    <span>
                      Scope: {rule.repositoryName ?? "All connected repos"}
                    </span>
                  </div>
                  {rule.suggestedFix ? (
                    <p className="text-xs text-zinc-400">
                      Suggested fix: {rule.suggestedFix}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={togglingId === rule.id}
                    onClick={() => void handleToggle(rule)}
                    className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {togglingId === rule.id
                      ? "Updating…"
                      : rule.enabled
                        ? "Disable"
                        : "Enable"}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(rule)}
                    className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                  >
                    Edit
                  </button>
                  {confirmDeleteId === rule.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deletingId === rule.id}
                        onClick={() => void handleDelete(rule.id)}
                        className="rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-200 ring-1 ring-rose-400/40 hover:bg-rose-500/30 disabled:opacity-50"
                      >
                        {deletingId === rule.id ? "Deleting…" : "Confirm"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-xs text-zinc-400 hover:text-zinc-200"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(rule.id)}
                      className="rounded-lg border border-rose-400/30 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-400/10"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
