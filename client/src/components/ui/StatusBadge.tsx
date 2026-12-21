const statusConfig: Record<
  string,
  { label: string; style: string; dot: string }
> = {
  COMPLETED: {
    label: "Completed",
    style: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25",
    dot: "bg-emerald-400",
  },
  PROCESSING: {
    label: "Processing",
    style: "bg-sky-500/10 text-sky-200 ring-sky-500/25",
    dot: "bg-sky-400 animate-pulse",
  },
  PENDING: {
    label: "Pending",
    style: "bg-amber-500/10 text-amber-200 ring-amber-500/25",
    dot: "bg-amber-400",
  },
  FAILED: {
    label: "Failed",
    style: "bg-rose-500/10 text-rose-300 ring-rose-500/25",
    dot: "bg-rose-400",
  },
  Approved: {
    label: "Approved",
    style: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25",
    dot: "bg-emerald-400",
  },
  "Changes requested": {
    label: "Changes requested",
    style: "bg-amber-500/10 text-amber-200 ring-amber-500/25",
    dot: "bg-amber-400",
  },
  "In review": {
    label: "In review",
    style: "bg-sky-500/10 text-sky-200 ring-sky-500/25",
    dot: "bg-sky-400",
  },
  Failed: {
    label: "Failed",
    style: "bg-rose-500/10 text-rose-300 ring-rose-500/25",
    dot: "bg-rose-400",
  },
};

const fallbackBadge = {
  label: "No reviews",
  style: "bg-white/[0.04] text-zinc-400 ring-white/[0.08]",
  dot: "bg-zinc-500",
};

export function StatusBadge({ status }: { status: string | null }) {
  const normalized = status ? status.toUpperCase() : "";
  const entry =
    (status ? statusConfig[status] : undefined) ??
    (normalized ? statusConfig[normalized] : undefined) ??
    (status
      ? {
          label: status,
          style: "bg-white/[0.04] text-zinc-300 ring-white/[0.08]",
          dot: "bg-zinc-400",
        }
      : fallbackBadge);

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${entry.style}`}
    >
      <span className={`size-1.5 rounded-full ${entry.dot}`} aria-hidden="true" />
      {entry.label}
    </span>
  );
}
