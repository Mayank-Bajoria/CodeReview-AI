import type { RepositorySummary } from "../../types/dashboard.ts";
import { StatusBadge } from "../ui/StatusBadge.tsx";

const languageColors: Record<string, string> = {
  TypeScript: "bg-sky-400",
  Swift: "bg-orange-400",
  HCL: "bg-violet-400",
  Python: "bg-yellow-300",
  Go: "bg-cyan-300",
};

export function RepositoryCard({
  repository,
}: {
  repository: RepositorySummary;
}) {
  const dot = languageColors[repository.language] ?? "bg-zinc-400";

  return (
    <article className="flex flex-col rounded-xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-sm shadow-black/20 transition hover:border-zinc-700 hover:bg-zinc-900">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-mono text-sm leading-5 text-zinc-100">
          {repository.name}
        </h3>
        <span className="shrink-0 text-xs text-zinc-500">
          {repository.updatedAt}
        </span>
      </div>
      <p className="mt-3 flex items-center gap-2 text-sm text-zinc-400">
        <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />
        {repository.language}
      </p>
      <div className="mt-5 flex items-center justify-between gap-3">
        <p className="text-sm text-zinc-300">
          <span className="font-medium text-zinc-100">
            {repository.openPrs}
          </span>{" "}
          open {repository.openPrs === 1 ? "PR" : "PRs"}
        </p>
        <StatusBadge status={repository.latestStatus} />
      </div>
    </article>
  );
}
