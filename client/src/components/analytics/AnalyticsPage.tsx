import { useEffect, useState } from "react";
import {
  fetchAnalytics,
  githubSignInUrl,
  type AnalyticsData,
  type AnalyticsRange,
} from "../../auth/github.ts";
import { StatCard, type OverviewStatCardData } from "../overview/StatCard.tsx";
import {
  AnalyticsIcon,
  IssuesIcon,
  PullRequestsIcon,
  QualityIcon,
} from "../ui/icons.tsx";

type AnalyticsPageProps = {
  signedIn: boolean;
};

const RANGE_OPTIONS: { value: AnalyticsRange; label: string }[] = [
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "all", label: "All time" },
];

const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: "bg-rose-500",
  HIGH: "bg-rose-400",
  MEDIUM: "bg-amber-400",
  LOW: "bg-cyan-400",
  INFO: "bg-zinc-400",
};

const CATEGORY_COLORS: Record<string, string> = {
  SECURITY: "bg-rose-400",
  BUG: "bg-amber-400",
  PERFORMANCE: "bg-cyan-400",
  MAINTAINABILITY: "bg-emerald-400",
  TESTING: "bg-violet-400",
};

function formatShortDate(isoDay: string): string {
  const date = new Date(`${isoDay}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return isoDay;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatLabel(value: string): string {
  const lower = value.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function AnalyticsPage({ signedIn }: AnalyticsPageProps) {
  const [range, setRange] = useState<AnalyticsRange>("30d");
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (!signedIn) {
      setData(null);
      setStatus("idle");
      setErrorMessage("");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setErrorMessage("");

    void fetchAnalytics(range)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Could not load analytics",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [signedIn, range]);

  if (!signedIn) {
    return (
      <section className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
        <h2 className="text-xl font-medium tracking-tight text-zinc-50">
          Analytics
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">
          Sign in with GitHub to view review trends, quality scores, and issue
          breakdowns across your connected repositories.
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

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-medium tracking-tight text-zinc-50">
          Code quality analytics
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          Review volume, quality trends, and issue distributions from PostgreSQL.
        </p>
      </div>
      <div
        className="inline-flex rounded-lg border border-white/[0.08] bg-[#11141B] p-1"
        role="group"
        aria-label="Date range"
      >
        {RANGE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setRange(option.value)}
            className={
              range === option.value
                ? "rounded-md bg-white/[0.1] px-3 py-1.5 text-xs font-medium text-zinc-50 shadow-sm"
                : "rounded-md px-3 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-200"
            }
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );

  if (status === "loading" || status === "idle") {
    return (
      <div className="space-y-6">
        {header}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]"
            />
          ))}
        </div>
        <div className="h-56 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]" />
      </div>
    );
  }

  if (status === "error" || !data) {
    return (
      <div className="space-y-6">
        {header}
        <p className="rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
          {errorMessage || "Could not load analytics"}
        </p>
      </div>
    );
  }

  const { summary, trends, issuesBySeverity, issuesByCategory, repositoryStats } =
    data;

  const statCards: OverviewStatCardData[] = [
    {
      id: "total",
      label: "Total Reviews",
      value: String(summary.totalReviews),
      hint: `${summary.failedReviews} failed in range`,
    },
    {
      id: "completed",
      label: "Completed Reviews",
      value: String(summary.completedReviews),
      hint: "Scored pull request reviews",
    },
    {
      id: "issues",
      label: "Issues Detected",
      value: String(summary.totalIssues),
      hint: "Across completed reviews",
    },
    {
      id: "quality",
      label: "Average Quality Score",
      value:
        summary.averageQualityScore !== null
          ? String(summary.averageQualityScore)
          : "—",
      suffix: summary.averageQualityScore !== null ? "/100" : undefined,
      hint:
        summary.averageQualityScore !== null
          ? "Mean across completed reviews"
          : "No completed reviews in range",
    },
  ];

  const statIcons = [
    <AnalyticsIcon />,
    <PullRequestsIcon />,
    <IssuesIcon />,
    <QualityIcon />,
  ];

  const maxDailyReviews = Math.max(
    1,
    ...trends.map((point) => point.totalReviews),
  );
  const maxSeverityCount = Math.max(
    1,
    ...issuesBySeverity.map((item) => item.count),
  );
  const maxCategoryCount = Math.max(
    1,
    ...issuesByCategory.map((item) => item.count),
  );

  return (
    <div className="space-y-6">
      {header}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((stat, idx) => (
          <StatCard key={stat.id} stat={stat} icon={statIcons[idx]} />
        ))}
      </div>

      {summary.totalReviews === 0 && repositoryStats.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-800 px-5 py-12 text-center text-sm text-zinc-500">
          No review data found for this date range. Try selecting a wider range
          or running a review on a pull request.
        </p>
      ) : (
        <>
          <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold tracking-tight text-zinc-50">
                  Review &amp; quality trends
                </h3>
                <p className="mt-0.5 text-sm text-zinc-500">
                  Daily review volume and average quality score over time.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-emerald-400" />
                  Reviews
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-sky-400" />
                  Quality score
                </span>
                <span className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-0.5 font-medium text-zinc-300 tabular-nums">
                  {trends.length} active {trends.length === 1 ? "day" : "days"}
                </span>
              </div>
            </div>

            {trends.length === 0 ? (
              <p className="mt-6 rounded-lg border border-dashed border-white/[0.1] px-4 py-8 text-center text-sm text-zinc-500">
                No reviews recorded in this date range.
              </p>
            ) : (
              <div className="mt-5 space-y-3">
                {trends.map((point) => {
                  const volumeWidth = Math.max(
                    6,
                    Math.round((point.totalReviews / maxDailyReviews) * 100),
                  );
                  return (
                    <div
                      key={point.date}
                      className="group relative grid grid-cols-[5rem_1fr_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-white/[0.03]"
                      title={`${point.date}: ${point.totalReviews} reviews (${point.completedReviews} completed, ${point.failedReviews} failed), ${point.totalIssues} issues, avg score ${point.averageQualityScore ?? "—"}`}
                    >
                      <span className="font-mono text-xs text-zinc-400">
                        {formatShortDate(point.date)}
                      </span>
                      <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-sky-400 transition-all duration-300"
                          style={{ width: `${volumeWidth}%` }}
                        />
                      </div>
                      <span className="text-right text-xs whitespace-nowrap text-zinc-300 tabular-nums">
                        {point.totalReviews}{" "}
                        {point.totalReviews === 1 ? "review" : "reviews"} ·{" "}
                        {point.totalIssues}{" "}
                        {point.totalIssues === 1 ? "issue" : "issues"} ·{" "}
                        <span className="font-medium text-emerald-300">
                          {point.averageQualityScore !== null
                            ? `${point.averageQualityScore}/100`
                            : "—"}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30">
              <h3 className="text-base font-semibold tracking-tight text-zinc-50">
                Issues by severity
              </h3>
              <p className="mt-0.5 text-sm text-zinc-500">
                Findings across completed reviews in the selected range.
              </p>
              <div className="mt-5 space-y-3.5">
                {issuesBySeverity.map((item) => {
                  const width =
                    item.count === 0
                      ? 0
                      : Math.max(
                          6,
                          Math.round((item.count / maxSeverityCount) * 100),
                        );
                  return (
                    <div key={item.severity} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-zinc-200">
                          {formatLabel(item.severity)}
                        </span>
                        <span className="font-medium text-zinc-400 tabular-nums">
                          {item.count}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            SEVERITY_COLORS[item.severity] ?? "bg-zinc-400"
                          }`}
                          style={{ width: `${width}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30">
              <h3 className="text-base font-semibold tracking-tight text-zinc-50">
                Issues by category
              </h3>
              <p className="mt-0.5 text-sm text-zinc-500">
                Distribution of findings by code quality category.
              </p>
              <div className="mt-5 space-y-3.5">
                {issuesByCategory.map((item) => {
                  const width =
                    item.count === 0
                      ? 0
                      : Math.max(
                          6,
                          Math.round((item.count / maxCategoryCount) * 100),
                        );
                  return (
                    <div key={item.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-zinc-200">
                          {formatLabel(item.category)}
                        </span>
                        <span className="font-medium text-zinc-400 tabular-nums">
                          {item.count}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            CATEGORY_COLORS[item.category] ?? "bg-emerald-400"
                          }`}
                          style={{ width: `${width}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#11141B] shadow-sm shadow-black/30">
            <div className="border-b border-white/[0.06] px-5 py-4">
              <h3 className="text-base font-semibold tracking-tight text-zinc-50">
                Repository statistics
              </h3>
              <p className="mt-0.5 text-sm text-zinc-500">
                Per-repository review totals and quality averages.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-left text-sm">
                <thead className="bg-black/25 text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
                  <tr>
                    <th scope="col" className="px-5 py-3">
                      Repository
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Language
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Total reviews
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Completed
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Issues
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Avg score
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {repositoryStats.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-5 py-10 text-center text-zinc-500"
                      >
                        No connected repositories found.
                      </td>
                    </tr>
                  ) : (
                    repositoryStats.map((repo) => (
                      <tr
                        key={repo.id}
                        className="transition-colors hover:bg-zinc-800/40"
                      >
                        <td className="px-5 py-4 font-mono text-xs text-zinc-100">
                          {repo.fullName}
                        </td>
                        <td className="px-5 py-4 text-zinc-400">
                          {repo.language ?? "Unknown"}
                        </td>
                        <td className="px-5 py-4 text-zinc-200">
                          {repo.totalReviews}
                        </td>
                        <td className="px-5 py-4 text-zinc-200">
                          {repo.completedReviews}
                        </td>
                        <td className="px-5 py-4 text-zinc-200">
                          {repo.totalIssues}
                        </td>
                        <td className="px-5 py-4 text-emerald-300">
                          {repo.averageQualityScore !== null
                            ? `${repo.averageQualityScore}/100`
                            : "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
