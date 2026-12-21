import type { PullRequestReview } from "../../types/dashboard.ts";
import { StatusBadge } from "../ui/StatusBadge.tsx";

type ReviewTableProps = {
  reviews: PullRequestReview[];
  query: string;
};

export function ReviewTable({ reviews, query }: ReviewTableProps) {
  return (
    <section className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900/70 shadow-sm shadow-black/20">
      <div className="flex items-end justify-between gap-4 border-b border-zinc-800 px-5 py-4">
        <div>
          <h2 className="text-base font-medium text-zinc-50">
            Recent pull request reviews
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Latest scored reviews in this workspace.
          </p>
        </div>
        <p className="text-sm text-zinc-500">{reviews.length} shown</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <caption className="sr-only">Recent pull request reviews</caption>
          <thead className="bg-zinc-950/40 text-xs tracking-wide text-zinc-500 uppercase">
            <tr>
              <th scope="col" className="px-5 py-3 font-medium">
                PR title
              </th>
              <th scope="col" className="px-5 py-3 font-medium">
                Repository
              </th>
              <th scope="col" className="px-5 py-3 font-medium">
                Author
              </th>
              <th scope="col" className="px-5 py-3 font-medium">
                Review status
              </th>
              <th scope="col" className="px-5 py-3 font-medium">
                Issues found
              </th>
              <th scope="col" className="px-5 py-3 font-medium">
                Date
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/90">
            {reviews.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-5 py-12 text-center text-zinc-500"
                >
                  No reviews match “{query}”.
                </td>
              </tr>
            ) : (
              reviews.map((review) => (
                <tr
                  key={review.id}
                  className="transition-colors hover:bg-zinc-800/40"
                >
                  <td className="px-5 py-4">
                    <p className="font-medium text-zinc-100">{review.title}</p>
                    <p className="mt-0.5 text-zinc-500">#{review.number}</p>
                  </td>
                  <td className="px-5 py-4 font-mono text-xs text-zinc-300">
                    {review.repository}
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-7 place-items-center rounded-full bg-zinc-800 text-[11px] font-medium text-zinc-200">
                        {review.initials}
                      </span>
                      <span className="text-zinc-200">{review.author}</span>
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    <StatusBadge status={review.status} />
                  </td>
                  <td className="px-5 py-4 text-zinc-200">
                    {review.issuesFound === 0 ? "None" : review.issuesFound}
                  </td>
                  <td className="px-5 py-4 whitespace-nowrap text-zinc-400">
                    {review.date}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
