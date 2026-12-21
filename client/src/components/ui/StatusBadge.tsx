import type { ReviewStatus } from "../../types/dashboard.ts";

const statusStyles: Record<ReviewStatus, string> = {
  Approved: "bg-emerald-400/10 text-emerald-300 ring-emerald-400/25",
  "Changes requested": "bg-amber-400/10 text-amber-200 ring-amber-400/25",
  "In review": "bg-cyan-400/10 text-cyan-200 ring-cyan-400/25",
  Failed: "bg-rose-400/10 text-rose-300 ring-rose-400/25",
};

export function StatusBadge({ status }: { status: ReviewStatus }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${statusStyles[status]}`}
    >
      {status}
    </span>
  );
}
