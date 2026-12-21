import type { ReactNode } from "react";
import type { SummaryStat } from "../../types/dashboard.ts";

const toneStyles = {
  positive: "text-emerald-300",
  negative: "text-rose-300",
  neutral: "text-zinc-400",
} as const;

type StatCardProps = {
  stat: SummaryStat;
  icon: ReactNode;
};

export function StatCard({ stat, icon }: StatCardProps) {
  return (
    <article className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-sm shadow-black/20 transition-colors hover:border-zinc-700">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-zinc-400">{stat.label}</p>
        <span className="grid size-8 place-items-center rounded-lg bg-cyan-400/10 text-cyan-300">
          {icon}
        </span>
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-50">
        {stat.value}
        {stat.suffix ? (
          <span className="ml-1 text-base font-medium text-zinc-500">
            {stat.suffix}
          </span>
        ) : null}
      </p>
      <p className={`mt-2 text-sm ${toneStyles[stat.tone]}`}>{stat.delta}</p>
    </article>
  );
}
