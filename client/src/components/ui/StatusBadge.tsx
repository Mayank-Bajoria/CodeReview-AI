const statusConfig: Record<string, { label: string; style: string }> = {
  COMPLETED: {
    label: "Completed",
    style: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
  },
  PROCESSING: {
    label: "Processing",
    style: "bg-cyan-400/10 text-cyan-200 ring-cyan-400/25",
  },
  PENDING: {
    label: "Pending",
    style: "bg-amber-400/10 text-amber-200 ring-amber-400/25",
  },
  FAILED: {
    label: "Failed",
    style: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
  },
  Approved: {
    label: "Approved",
    style: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
  },
  "Changes requested": {
    label: "Changes requested",
    style: "bg-amber-400/10 text-amber-200 ring-amber-400/25",
  },
  "In review": {
    label: "In review",
    style: "bg-cyan-400/10 text-cyan-200 ring-cyan-400/25",
  },
  Failed: {
    label: "Failed",
    style: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
  },
};

const fallbackBadge = {
  label: "No reviews",
  style: "bg-zinc-800/70 text-zinc-400 ring-zinc-700/80",
};

export function StatusBadge({ status }: { status: string | null }) {
  const normalized = status ? status.toUpperCase() : "";
  const entry =
    (status ? statusConfig[status] : undefined) ??
    (normalized ? statusConfig[normalized] : undefined) ??
    (status
      ? { label: status, style: "bg-zinc-800/70 text-zinc-300 ring-zinc-700/80" }
      : fallbackBadge);

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${entry.style}`}
    >
      {entry.label}
    </span>
  );
}
