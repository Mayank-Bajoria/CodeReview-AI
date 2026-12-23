import type { OverviewRepository } from "../../auth/github.ts";
import { StatusBadge } from "../ui/StatusBadge.tsx";

const languageColors: Record<string, string> = {
  TypeScript: "bg-sky-400",
  JavaScript: "bg-amber-300",
  Swift: "bg-orange-400",
  HCL: "bg-violet-400",
  Python: "bg-yellow-300",
  Go: "bg-cyan-300",
};

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function RepositoryCard({
  repository,
}: {
  repository: OverviewRepository;
}) {
  const languageLabel = repository.language ?? "Unknown";
  const dot = languageColors[languageLabel] ?? "bg-zinc-500";

  return (
    <article className="flex flex-col rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30 transition-all duration-150 hover:border-white/[0.14] hover:bg-[#141821]">
      <div className="flex items-start justify-between gap-3">
        <h3 className="truncate font-mono text-sm leading-5 font-medium text-zinc-100">
          {repository.fullName}
        </h3>
        <span className="shrink-0 text-xs text-zinc-500">
          {formatDate(repository.updatedAt)}
        </span>
      </div>
      <p className="mt-3 flex items-center gap-2 text-xs text-zinc-400">
        <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />
        {languageLabel}
      </p>
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/[0.05] pt-3.5">
        <p className="text-xs text-zinc-400 tabular-nums">
          <span className="font-semibold text-zinc-100">
            {repository.openPullRequests}
          </span>{" "}
          open {repository.openPullRequests === 1 ? "PR" : "PRs"}
        </p>
        <StatusBadge status={repository.latestReviewStatus} />
      </div>
    </article>
  );
}
