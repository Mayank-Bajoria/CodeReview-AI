import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  fetchOverview,
  githubSignInUrl,
  type OverviewData,
} from "../../auth/github.ts";
import {
  AnalyticsIcon,
  IssuesIcon,
  PullRequestsIcon,
  QualityIcon,
  RepositoriesIcon,
} from "../ui/icons.tsx";
import { RepositoryCard } from "./RepositoryCard.tsx";
import { ReviewTable } from "./ReviewTable.tsx";
import { StatCard, type OverviewStatCardData } from "./StatCard.tsx";

const statIcons: Record<string, ReactNode> = {
  repositories: <RepositoriesIcon />,
  reviews: <PullRequestsIcon />,
  issues: <IssuesIcon />,
  quality: <QualityIcon />,
};

type OverviewPageProps = {
  signedIn: boolean;
  query: string;
};

function matchesQuery(values: (string | null)[], query: string) {
  return values.some(
    (value) => value !== null && value.toLowerCase().includes(query),
  );
}

export function OverviewPage({ signedIn, query }: OverviewPageProps) {
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (!signedIn) {
      setOverview(null);
      setStatus("idle");
      setErrorMessage("");
      return;
    }

    let cancelled = false;
    setStatus("loading");
    setErrorMessage("");

    void fetchOverview()
      .then((data) => {
        if (cancelled) return;
        setOverview(data);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Could not load overview",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  const normalizedQuery = query.trim().toLowerCase();

  const visibleReviews = useMemo(() => {
    const items = overview?.recentReviews ?? [];
    if (!normalizedQuery) return items;
    return items.filter((review) =>
      matchesQuery(
        [
          review.pullRequestTitle,
          review.repositoryName,
          review.authorLogin,
          review.status,
          review.riskLevel,
        ],
        normalizedQuery,
      ),
    );
  }, [overview, normalizedQuery]);

  const visibleRepositories = useMemo(() => {
    const items = overview?.repositories ?? [];
    if (!normalizedQuery) return items;
    return items.filter((repository) =>
      matchesQuery(
        [
          repository.fullName,
          repository.language,
          repository.latestReviewStatus,
        ],
        normalizedQuery,
      ),
    );
  }, [overview, normalizedQuery]);

  if (!signedIn) {
    return (
      <section className="rounded-xl border border-dashed border-white/[0.1] bg-[#11141B]/60 px-6 py-16 text-center">
        <h2 className="text-xl font-semibold tracking-tight text-zinc-50">
          Workspace overview
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">
          Sign in with GitHub to view repository metrics, recent pull request
          reviews, and code quality trends.
        </p>
        <a
          href={githubSignInUrl}
          className="mt-6 inline-flex rounded-lg bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-950 transition hover:bg-white"
        >
          Sign in with GitHub
        </a>
      </section>
    );
  }

  if (status === "loading" || status === "idle") {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-50">
            Workspace overview
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Loading workspace metrics…
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]" />
      </div>
    );
  }

  if (status === "error" || !overview) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight text-zinc-50">
          Workspace overview
        </h2>
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {errorMessage || "Could not load overview"}
        </p>
      </div>
    );
  }

  const { stats } = overview;
  const statCards: OverviewStatCardData[] = [
    {
      id: "repositories",
      label: "Connected Repositories",
      value: String(stats.connectedRepositories),
      hint:
        stats.connectedRepositories === 1
          ? "1 repository linked"
          : `${stats.connectedRepositories} repositories linked`,
    },
    {
      id: "reviews",
      label: "Completed Reviews",
      value: String(stats.completedReviews),
      hint: "Across connected repositories",
    },
    {
      id: "issues",
      label: "Issues Detected",
      value: String(stats.totalIssues),
      hint: "From completed reviews",
    },
    {
      id: "quality",
      label: "Average Code Quality Score",
      value:
        stats.averageQualityScore !== null
          ? String(stats.averageQualityScore)
          : "—",
      suffix: stats.averageQualityScore !== null ? "/100" : undefined,
      hint:
        stats.averageQualityScore !== null
          ? "Mean across completed reviews"
          : "No completed reviews yet",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-50">
            Workspace overview
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Review activity across your connected repositories.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-[#11141B] px-3 py-1 text-xs font-medium text-zinc-300 tabular-nums">
          <span className="size-1.5 rounded-full bg-emerald-400" />
          {stats.connectedRepositories}{" "}
          {stats.connectedRepositories === 1 ? "repository" : "repositories"}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((stat) => (
          <StatCard
            key={stat.id}
            stat={stat}
            icon={statIcons[stat.id] ?? <AnalyticsIcon />}
          />
        ))}
      </div>

      <ReviewTable reviews={visibleReviews} query={query.trim()} />

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-50">
              Connected repositories
            </h2>
            <p className="mt-0.5 text-sm text-zinc-500">
              Repositories currently tracked by CodeReview AI.
            </p>
          </div>
        </div>
        {visibleRepositories.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/[0.1] bg-[#11141B]/40 px-5 py-10 text-center text-sm text-zinc-500">
            {query.trim()
              ? `No repositories match “${query.trim()}”.`
              : "No connected repositories yet. Connect a repository to start reviewing pull requests."}
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {visibleRepositories.map((repository) => (
              <RepositoryCard key={repository.id} repository={repository} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
