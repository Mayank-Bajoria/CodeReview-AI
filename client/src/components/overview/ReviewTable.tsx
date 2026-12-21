import type { OverviewRecentReview } from "../../auth/github.ts";
import { StatusBadge } from "../ui/StatusBadge.tsx";

type ReviewTableProps = {
  reviews: OverviewRecentReview[];
  query: string;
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

function formatRisk(risk: string | null): string {
  if (!risk) return "—";
  const lower = risk.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function ReviewTable({ reviews, query }: ReviewTableProps) {
  return (
    <section className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#11141B] shadow-sm shadow-black/30">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] px-5 py-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-zinc-50">
            Recent pull request reviews
          </h2>
          <p className="mt-0.5 text-sm text-zinc-500">
            Latest reviews across your connected repositories.
          </p>
        </div>
        <span className="rounded-full border border-white/[0.07] bg-white/[0.03] px-2.5 py-0.5 text-xs font-medium text-zinc-400 tabular-nums">
          {reviews.length} shown
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <caption className="sr-only">Recent pull request reviews</caption>
          <thead className="bg-black/25 text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
            <tr>
              <th scope="col" className="px-5 py-3">
                PR title
              </th>
              <th scope="col" className="px-5 py-3">
                Repository
              </th>
              <th scope="col" className="px-5 py-3">
                Author
              </th>
              <th scope="col" className="px-5 py-3">
                Review status
              </th>
              <th scope="col" className="px-5 py-3">
                Score / Risk
              </th>
              <th scope="col" className="px-5 py-3">
                Issues found
              </th>
              <th scope="col" className="px-5 py-3">
                Date
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {reviews.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-5 py-12 text-center text-sm text-zinc-500"
                >
                  {query
                    ? `No reviews match “${query}”.`
                    : "No reviews yet. Run a review on a pull request to see results here."}
                </td>
              </tr>
            ) : (
              reviews.map((review) => {
                const initials =
                  review.authorLogin.slice(0, 2).toUpperCase() || "GH";

                return (
                  <tr
                    key={review.id}
                    className="transition-colors duration-150 hover:bg-white/[0.03]"
                  >
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-zinc-100">
                        {review.pullRequestTitle}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-zinc-500">
                        #{review.pullRequestNumber}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-zinc-300">
                      {review.repositoryName}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span className="grid size-7 place-items-center rounded-full bg-zinc-800 text-[11px] font-semibold text-zinc-200 ring-1 ring-white/[0.08]">
                          {initials}
                        </span>
                        <span className="text-zinc-200">
                          {review.authorLogin}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={review.status} />
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap tabular-nums">
                      <span
                        className={
                          review.qualityScore !== null &&
                          review.qualityScore >= 80
                            ? "font-medium text-emerald-300"
                            : "text-zinc-200"
                        }
                      >
                        {review.qualityScore !== null
                          ? `${review.qualityScore}/100`
                          : "—"}
                      </span>
                      <span className="ml-2 text-xs text-zinc-500">
                        {formatRisk(review.riskLevel)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-zinc-200 tabular-nums">
                      {review.issuesFound === 0 ? (
                        <span className="text-zinc-500">None</span>
                      ) : (
                        review.issuesFound
                      )}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap text-xs text-zinc-400">
                      {formatDate(review.reviewedAt)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
