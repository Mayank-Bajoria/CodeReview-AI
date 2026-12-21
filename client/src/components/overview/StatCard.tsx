import type { ReactNode } from "react";

export type OverviewStatCardData = {
  id: string;
  label: string;
  value: string;
  suffix?: string;
  hint: string;
};

type StatCardProps = {
  stat: OverviewStatCardData;
  icon: ReactNode;
};

export function StatCard({ stat, icon }: StatCardProps) {
  return (
    <article className="group rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30 transition-all duration-150 hover:border-white/[0.14] hover:bg-[#141821]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium tracking-wide text-zinc-400">
          {stat.label}
        </p>
        <span className="grid size-8 place-items-center rounded-lg bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/20 transition-colors group-hover:bg-emerald-500/15">
          {icon}
        </span>
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-50 tabular-nums">
        {stat.value}
        {stat.suffix ? (
          <span className="ml-1 text-base font-medium text-zinc-500">
            {stat.suffix}
          </span>
        ) : null}
      </p>
      <p className="mt-2 text-xs text-zinc-500">{stat.hint}</p>
    </article>
  );
}
