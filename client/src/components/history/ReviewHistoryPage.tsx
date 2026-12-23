import { useEffect, useState } from "react";
import {
  fetchAllReviews,
  githubSignInUrl,
  type ReviewHistoryEntry,
  type ReviewHistoryList,
} from "../../auth/github.ts";
import type { NavId } from "../../types/dashboard.ts";

// ── Types ────────────────────────────────────────────────────────────────────

type ReviewHistoryPageProps = {
  signedIn: boolean;
  /**
   * Called when the user clicks "View PR" on a history entry.
   * The parent (App.tsx) navigates to the Pull Requests section and
   * pre-selects the given PR id so the detail view opens immediately.
   */
  onNavigateToPr: (nav: NavId, pullRequestId: string) => void;
};

// ── Main page component ───────────────────────────────────────────────────────

export function ReviewHistoryPage({
  signedIn,
  onNavigateToPr,
}: ReviewHistoryPageProps) {
  const [result, setResult] = useState<ReviewHistoryList | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState("");

  // Reload whenever signedIn state or page changes.
  useEffect(() => {
    if (!signedIn) {
      setResult(null);
      setStatus("idle");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setErrorMessage("");

    void fetchAllReviews(page)
      .then((data) => {
        if (cancelled) return;
        setResult(data);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Could not load review history",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [signedIn, page]);

  // ── Not signed in ───────────────────────────────────────────────────────────
  if (!signedIn) {
    return (
      <section className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
        <h2 className="text-xl font-medium tracking-tight text-zinc-50">
          Review History
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">
          Sign in with GitHub to see completed reviews across your connected
          repositories.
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

  // ── Loading ─────────────────────────────────────────────────────────────────
  if (status === "loading" || status === "idle") {
    return (
      <section className="space-y-4">
        <PageHeader total={null} />
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-20 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]"
            />
          ))}
        </div>
      </section>
    );
  }

  // ── Error ───────────────────────────────────────────────────────────────────
  if (status === "error") {
    return (
      <section>
        <PageHeader total={null} />
        <p className="mt-6 rounded-xl border border-rose-400/30 bg-rose-400/10 px-6 py-8 text-center text-sm text-rose-100">
          {errorMessage}
        </p>
      </section>
    );
  }

  // ── Empty state ─────────────────────────────────────────────────────────────
  if (!result || result.reviews.length === 0) {
    return (
      <section>
        <PageHeader total={result?.total ?? 0} />
        <div className="mt-6 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
          <p className="text-sm text-zinc-400">
            No completed reviews yet. Open a pull request and run an AI Review
            to see results here.
          </p>
        </div>
      </section>
    );
  }

  // ── Populated list ──────────────────────────────────────────────────────────
  return (
    <section>
      <PageHeader total={result.total} />

      <ul className="mt-6 divide-y divide-white/[0.05] overflow-hidden rounded-xl border border-white/[0.07] bg-[#11141B] shadow-sm shadow-black/30">
        {result.reviews.map((entry) => (
          <ReviewHistoryRow
            key={entry.id}
            entry={entry}
            onNavigateToPr={onNavigateToPr}
          />
        ))}
      </ul>

      {result.totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-200 disabled:text-zinc-600"
          >
            Previous
          </button>
          <p className="text-sm text-zinc-500">
            Page {result.page} of {result.totalPages}
          </p>
          <button
            type="button"
            disabled={page >= result.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-200 disabled:text-zinc-600"
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function PageHeader({ total }: { total: number | null }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-medium tracking-tight text-zinc-50">
          Review History
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          Completed AI reviews across all connected repositories.
        </p>
      </div>
      {total !== null && (
        <p className="text-sm text-zinc-500">{total} review{total !== 1 ? "s" : ""}</p>
      )}
    </div>
  );
}

type ReviewHistoryRowProps = {
  entry: ReviewHistoryEntry;
  onNavigateToPr: (nav: NavId, pullRequestId: string) => void;
};

function ReviewHistoryRow({ entry, onNavigateToPr }: ReviewHistoryRowProps) {
  return (
    <li className="flex flex-col gap-3 px-5 py-4 transition-colors duration-150 hover:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between">
      {/* Left: repo + PR info */}
      <div className="min-w-0 flex-1">
        {/* Repository name */}
        <p className="font-mono text-xs text-zinc-500">{entry.repositoryName}</p>

        {/* PR title + number */}
        <p className="mt-1 truncate text-sm font-medium text-zinc-100">
          <span className="mr-2 text-zinc-500">#{entry.pullRequestNumber}</span>
          {entry.pullRequestTitle}
        </p>

        {/* Commit SHA + date */}
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
          <span className="font-mono">{entry.commitSha.slice(0, 7)}</span>
          <span>·</span>
          <span>{entry.completedAt ? formatDate(entry.completedAt) : formatDate(entry.createdAt)}</span>
        </p>
      </div>

      {/* Middle: score + risk + findings badges */}
      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
        {/* Quality score pill */}
        <ScorePill score={entry.qualityScore} />

        {/* Risk level badge */}
        <RiskBadge risk={entry.riskLevel} />

        {/* Findings count */}
        <span className="inline-flex items-center rounded-full border border-zinc-700 bg-zinc-800/60 px-2.5 py-0.5 text-xs text-zinc-300">
          {entry.issuesFound} {entry.issuesFound === 1 ? "finding" : "findings"}
        </span>
      </div>

      {/* Right: navigate button */}
      <div className="sm:shrink-0">
        <button
          type="button"
          onClick={() => onNavigateToPr("pull-requests", entry.pullRequestId)}
          className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-600 hover:bg-zinc-700 transition-colors"
        >
          View PR
        </button>
      </div>
    </li>
  );
}

function ScorePill({ score }: { score: number | null }) {
  if (score === null) {
    return (
      <span className="inline-flex items-center rounded-full border border-zinc-700 bg-zinc-800/60 px-2.5 py-0.5 text-xs text-zinc-400">
        — / 100
      </span>
    );
  }

  // Colour-code by quality: green ≥ 80, amber 60–79, red < 60
  const colorClass =
    score >= 80
      ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
      : score >= 60
        ? "border-amber-400/30 bg-amber-400/10 text-amber-200"
        : "border-rose-400/30 bg-rose-400/10 text-rose-300";

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${colorClass}`}
    >
      {score} / 100
    </span>
  );
}

function RiskBadge({ risk }: { risk: string | null }) {
  const label = formatRisk(risk);

  const colorClass =
    risk === "CRITICAL" || risk === "HIGH"
      ? "border-rose-400/30 bg-rose-400/10 text-rose-300"
      : risk === "MEDIUM"
        ? "border-amber-400/30 bg-amber-400/10 text-amber-200"
        : "border-emerald-400/30 bg-emerald-400/10 text-emerald-300";

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs ${colorClass}`}
    >
      {label}
    </span>
  );
}

// ── Pure helpers ──────────────────────────────────────────────────────────────

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatRisk(risk: string | null): string {
  if (!risk) return "Low";
  const map: Record<string, string> = {
    CRITICAL: "Critical",
    HIGH: "High",
    MEDIUM: "Medium",
    LOW: "Low",
  };
  return map[risk] ?? risk;
}

