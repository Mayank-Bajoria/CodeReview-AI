import { useEffect, useRef, useState } from "react";
import {
  fetchPullRequestReviews,
  publishPullRequestReview,
  runPullRequestReview,
  type PublishedReviewResult,
  type PullRequestReview,
  type ReviewFinding,
} from "../../auth/github.ts";

type PullRequestReviewSectionProps = {
  pullRequestId: string;
  headSha: string;
};

export function PullRequestReviewSection({
  pullRequestId,
  headSha,
}: PullRequestReviewSectionProps) {
  const [reviews, setReviews] = useState<PullRequestReview[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [historyMessage, setHistoryMessage] = useState("");
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [publishError, setPublishError] = useState("");
  const [publishResults, setPublishResults] = useState<Record<string, PublishedReviewResult>>({});
  const runningRef = useRef(false);

  async function loadHistory() {
    const next = await fetchPullRequestReviews(pullRequestId);
    setReviews(next);
    setSelectedId((current) =>
      current && next.some((review) => review.id === current)
        ? current
        : (next[0]?.id ?? null),
    );
    setStatus("ready");
  }

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setError("");
    setNotice("");

    void fetchPullRequestReviews(pullRequestId)
      .then((next) => {
        if (cancelled) return;
        setReviews(next);
        setSelectedId(next[0]?.id ?? null);
        setStatus("ready");
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setHistoryMessage(
          caught instanceof Error ? caught.message : "Could not load reviews",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [pullRequestId]);

  const selected = reviews.find((review) => review.id === selectedId) ?? null;
  const inProgress = reviews.some(
    (review) => review.status === "PENDING" || review.status === "PROCESSING",
  );

  async function runReview() {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setError("");
    setNotice("");

    try {
      const review = await runPullRequestReview(pullRequestId);
      const alreadyListed = reviews.some((item) => item.id === review.id);
      setNotice(alreadyListed ? "This commit already has a saved review." : "");
      if (review.status === "FAILED") {
        setError(review.failureMessage ?? "The review failed.");
      }
      setReviews((current) => [
        review,
        ...current.filter((item) => item.id !== review.id),
      ]);
      setSelectedId(review.id);
      setStatus("ready");
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "Could not run AI review");
      try {
        await loadHistory();
      } catch {
        setStatus("error");
      }
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  }

  async function publishReview(review: PullRequestReview) {
    if (review.status !== "COMPLETED" || review.githubReviewId || publishingId) return;
    if (!window.confirm("Post this review's inline findings to GitHub? This will create a COMMENT review on the pull request.")) return;
    setPublishingId(review.id);
    setPublishError("");
    try {
      const result = await publishPullRequestReview(pullRequestId, review.id);
      setPublishResults((current) => ({ ...current, [review.id]: result }));
      setReviews((current) => current.map((item) => item.id === review.id
        ? { ...item, githubReviewId: result.githubReviewId, publishedAt: new Date().toISOString() }
        : item));
    } catch (caught: unknown) {
      setPublishError(caught instanceof Error ? caught.message : "Could not publish review to GitHub");
    } finally {
      setPublishingId(null);
    }
  }

  return (
    <div className="mt-8 border-t border-zinc-800 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-medium text-zinc-50">AI review</h3>
          <p className="mt-1 text-sm text-zinc-500">
            Reviews use the configured analysis provider and are saved against each commit.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runReview()}
          disabled={running || inProgress}
          className="rounded-lg bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-950 hover:bg-white disabled:cursor-default disabled:bg-zinc-800 disabled:text-zinc-400"
        >
          {running ? "Running review…" : inProgress ? "Review in progress" : "Run AI Review"}
        </button>
      </div>
      {error ? (
        <p className="mt-4 rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-4 rounded-lg border border-cyan-400/20 bg-cyan-400/10 px-4 py-3 text-sm text-cyan-100">
          {notice}
        </p>
      ) : null}
      {status === "loading" ? (
        <p className="mt-4 text-sm text-zinc-400">Loading reviews…</p>
      ) : status === "error" ? (
        <p className="mt-4 text-sm text-rose-100">{historyMessage}</p>
      ) : reviews.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-zinc-800 px-5 py-8 text-center text-sm text-zinc-500">
          No reviews yet.
        </p>
      ) : (
        <>
          {selected ? <ReviewSummary review={selected} /> : null}
          {selected?.status === "COMPLETED" ? (
            <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-950/40 p-4">
              {selected.githubReviewId ? (
                <div className="text-sm text-emerald-200">
                  <p>Published to GitHub{selected.publishedAt ? ` · ${formatDate(selected.publishedAt)}` : ""}.</p>
                  {publishResults[selected.id] ? (
                    <p className="mt-1 text-zinc-300">
                      {publishResults[selected.id].commentsPublished} inline comments published · {publishResults[selected.id].findingsSkipped} findings skipped
                    </p>
                  ) : null}
                  {publishResults[selected.id]?.githubReviewUrl ? (
                    <a className="mt-2 inline-block text-cyan-300 underline hover:text-cyan-200" href={publishResults[selected.id].githubReviewUrl} target="_blank" rel="noreferrer">View GitHub review</a>
                  ) : null}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void publishReview(selected)}
                  disabled={publishingId !== null || selected.commitSha !== headSha || selected.findings.length === 0}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-sm font-medium text-zinc-100 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:text-zinc-500"
                >
                  {publishingId === selected.id ? "Publishing…" : "Post Review to GitHub"}
                </button>
              )}
              {publishError ? <p className="mt-3 text-sm text-rose-200">{publishError}</p> : null}
              {selected.commitSha !== headSha && !selected.githubReviewId ? <p className="mt-2 text-xs text-zinc-500">This review is for an older commit and cannot be published.</p> : null}
              {selected.findings.length === 0 && !selected.githubReviewId ? <p className="mt-2 text-xs text-zinc-500">There are no findings to publish.</p> : null}
            </div>
          ) : null}
          <div className="mt-6">
            <h4 className="text-sm font-medium text-zinc-200">Review history</h4>
            <ul className="mt-3 divide-y divide-zinc-800 overflow-hidden rounded-xl border border-zinc-800">
              {reviews.map((review) => (
                <li key={review.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(review.id)}
                    className={
                      review.id === selectedId
                        ? "flex w-full flex-wrap items-center justify-between gap-3 bg-zinc-800/60 px-4 py-3 text-left"
                        : "flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left hover:bg-zinc-800/40"
                    }
                  >
                    <span className="text-sm text-zinc-200">
                      {formatReviewStatus(review.status)} · {formatDate(review.createdAt)}
                      {review.commitSha === headSha ? " · Current commit" : ""}
                    </span>
                    <span className="text-sm text-zinc-400">
                      {review.qualityScore ?? "—"} score · {review.issuesFound} findings
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

function ReviewSummary({ review }: { review: PullRequestReview }) {
  return (
    <div className="mt-5">
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <DetailItem label="Status" value={formatReviewStatus(review.status)} />
        <DetailItem label="Quality score" value={review.qualityScore?.toString() ?? "—"} />
        <DetailItem label="Risk level" value={formatRisk(review.riskLevel)} />
        <DetailItem label="Findings" value={String(review.issuesFound)} />
      </dl>
      {review.status === "FAILED" ? (
        <p className="mt-4 rounded-lg border border-rose-400/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
          {review.failureMessage ?? "The review failed."}
        </p>
      ) : (
        <p className="mt-4 text-sm leading-6 text-zinc-200">
          {review.summary?.trim() || "No summary"}
        </p>
      )}
      {review.findings.length > 0 ? (
        <ul className="mt-4 space-y-3">
          {review.findings.map((finding) => (
            <FindingCard key={finding.id} finding={finding} />
          ))}
        </ul>
      ) : review.status === "COMPLETED" ? (
        <p className="mt-4 text-sm text-zinc-500">This review did not report any findings.</p>
      ) : null}
    </div>
  );
}

function FindingCard({ finding }: { finding: ReviewFinding }) {
  return (
    <li className={`rounded-xl border px-4 py-4 ${severityClass(finding.severity)}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium tracking-wide uppercase">
          {finding.severity}
        </span>
        <span className="text-xs text-zinc-400">{finding.category}</span>
      </div>
      <h5 className="mt-2 text-sm font-medium text-zinc-50">{finding.title}</h5>
      <p className="mt-2 text-sm leading-6 text-zinc-300">{finding.description}</p>
      <p className="mt-3 font-mono text-xs text-zinc-400">
        {finding.filePath}:{finding.startLine}
        {finding.endLine !== finding.startLine ? `–${finding.endLine}` : ""}
      </p>
      {finding.suggestedFix ? (
        <p className="mt-3 text-sm leading-6 text-zinc-200">
          <span className="text-zinc-500">Suggested fix. </span>
          {finding.suggestedFix}
        </p>
      ) : null}
    </li>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950/40 px-3 py-3">
      <dt className="text-xs text-zinc-500">{label}</dt>
      <dd className="mt-1 text-sm text-zinc-100">{value}</dd>
    </div>
  );
}

function severityClass(severity: string): string {
  const normalized = severity.toLowerCase();
  if (normalized === "critical" || normalized === "high") {
    return "border-rose-400/40 bg-rose-400/10 text-rose-100";
  }
  if (normalized === "medium") {
    return "border-amber-400/40 bg-amber-400/10 text-amber-100";
  }
  return "border-zinc-800 bg-zinc-950/40 text-zinc-300";
}

function formatReviewStatus(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === "completed") return "Completed";
  if (normalized === "failed") return "Failed";
  if (normalized === "processing") return "Processing";
  if (normalized === "pending") return "Pending";
  return status;
}

function formatRisk(risk: string | null): string {
  if (!risk) return "—";
  const normalized = risk.toLowerCase();
  if (normalized === "critical") return "Critical";
  if (normalized === "high") return "High";
  if (normalized === "medium") return "Medium";
  if (normalized === "low") return "Low";
  return risk;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
