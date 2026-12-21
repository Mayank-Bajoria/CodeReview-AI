import type { ReactNode } from "react";
import type {
  PullRequestReview,
  RepositorySummary,
  SummaryStat,
} from "../../types/dashboard.ts";
import {
  AnalyticsIcon,
  IssuesIcon,
  PullRequestsIcon,
  QualityIcon,
  RepositoriesIcon,
} from "../ui/icons.tsx";
import { RepositoryCard } from "./RepositoryCard.tsx";
import { ReviewTable } from "./ReviewTable.tsx";
import { StatCard } from "./StatCard.tsx";

const statIcons: Record<string, ReactNode> = {
  repositories: <RepositoriesIcon />,
  reviews: <PullRequestsIcon />,
  issues: <IssuesIcon />,
  quality: <QualityIcon />,
};

type OverviewPageProps = {
  stats: SummaryStat[];
  reviews: PullRequestReview[];
  repositories: RepositorySummary[];
  query: string;
};

export function OverviewPage({
  stats,
  reviews,
  repositories,
  query,
}: OverviewPageProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium tracking-tight text-zinc-50">
            Workspace overview
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Preview activity for the Northwind engineering workspace.
          </p>
        </div>
        <span className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
          Last 7 days
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <StatCard
            key={stat.id}
            stat={stat}
            icon={statIcons[stat.id] ?? <AnalyticsIcon />}
          />
        ))}
      </div>

      <ReviewTable reviews={reviews} query={query} />

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-medium text-zinc-50">
              Connected repositories
            </h2>
            <p className="mt-1 text-sm text-zinc-500">
              Repositories currently sending pull requests for review.
            </p>
          </div>
        </div>
        {repositories.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-800 px-5 py-10 text-center text-sm text-zinc-500">
            No repositories match “{query}”.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {repositories.map((repository) => (
              <RepositoryCard key={repository.id} repository={repository} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
