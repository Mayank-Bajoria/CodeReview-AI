import { useEffect, useState } from "react";
import {
  fetchPullRequest,
  fetchPullRequests,
  githubSignInUrl,
  type PullRequestDetail,
  type PullRequestSummary,
} from "../../auth/github.ts";
import { PullRequestReviewSection } from "./PullRequestReview.tsx";

type PullRequestsPageProps = {
  signedIn: boolean;
  query: string;
  /** When provided, the PR detail view opens immediately for this id. */
  initialSelectedPrId?: string | null;
};

export function PullRequestsPage({ signedIn, query, initialSelectedPrId }: PullRequestsPageProps) {
  const [pullRequests, setPullRequests] = useState<PullRequestSummary[]>([]);
  const [repositories, setRepositories] = useState<
    { githubId: string; fullName: string }[]
  >([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"" | "open" | "closed">("");
  const [repositoryGithubId, setRepositoryGithubId] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [message, setMessage] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedPrId ?? null);
  const filterKey = `${state}|${repositoryGithubId}|${query}`;
  const [appliedFilter, setAppliedFilter] = useState(filterKey);

  if (appliedFilter !== filterKey) {
    setAppliedFilter(filterKey);
    setPage(1);
  }

  useEffect(() => {
    if (!signedIn) {
      setPullRequests([]);
      setStatus("idle");
      return;
    }

    let cancelled = false;
    setStatus("loading");

    void fetchPullRequests({
      page,
      state,
      repositoryGithubId,
      search: query,
    })
      .then((result) => {
        if (cancelled) return;
        setPullRequests(result.pullRequests);
        setRepositories(result.repositories);
        setTotal(result.total);
        setTotalPages(result.totalPages);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMessage(
          error instanceof Error ? error.message : "Could not load pull requests",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [signedIn, page, state, repositoryGithubId, query]);

  if (!signedIn) {
    return (
      <section className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
        <h2 className="text-xl font-medium tracking-tight text-zinc-50">
          Pull requests
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">
          Sign in with GitHub to see pull requests from repositories you have connected.
        </p>
        <a
          href={githubSignInUrl}
          className="mt-6 inline-flex rounded-lg bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-white"
        >
          Sign in with GitHub
        </a>
      </section>
    );
  }

  if (selectedId) {
    return (
      <PullRequestDetailView
        id={selectedId}
        onBack={() => setSelectedId(null)}
      />
    );
  }

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium tracking-tight text-zinc-50">
            Pull requests
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Received from repositories connected to this account.
          </p>
        </div>
        <p className="text-sm text-zinc-500">{total} total</p>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <FilterButton active={state === ""} onClick={() => setState("")}>
          All
        </FilterButton>
        <FilterButton active={state === "open"} onClick={() => setState("open")}>
          Open
        </FilterButton>
        <FilterButton
          active={state === "closed"}
          onClick={() => setState("closed")}
        >
          Closed
        </FilterButton>
        <select
          id="pr-repo-filter"
          name="pr-repo-filter"
          value={repositoryGithubId}
          onChange={(event) => setRepositoryGithubId(event.target.value)}
          className="rounded-lg border border-white/[0.08] bg-[#11141B] px-3 py-1.5 text-sm text-zinc-200 outline-none focus:border-emerald-500/40"
          aria-label="Filter by repository"
        >
          <option value="">All repositories</option>
          {repositories.map((repository) => (
            <option key={repository.githubId} value={repository.githubId}>
              {repository.fullName}
            </option>
          ))}
        </select>
      </div>
      {status === "loading" || status === "idle" ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-20 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]"
            />
          ))}
        </div>
      ) : status === "error" ? (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-6 py-12 text-center text-sm text-rose-100">
          {message}
        </p>
      ) : pullRequests.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/[0.1] bg-[#11141B]/40 px-5 py-10 text-center text-sm text-zinc-500">
          No pull requests match these filters.
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-white/[0.07] bg-[#11141B] shadow-sm shadow-black/30">
          <ul className="divide-y divide-white/[0.05]">
            {pullRequests.map((pullRequest) => (
              <li key={pullRequest.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(pullRequest.id)}
                  className="flex w-full flex-col gap-2.5 px-5 py-4 text-left transition-colors duration-150 hover:bg-white/[0.03]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-medium text-zinc-100">
                        {pullRequest.title}
                      </p>
                      <p className="mt-1 font-mono text-xs text-zinc-500">
                        #{pullRequest.number} · {pullRequest.repositoryName}
                      </p>
                    </div>
                    <StatePill state={pullRequest.state} />
                  </div>
                  <p className="text-xs text-zinc-400">
                    <span className="font-medium text-zinc-300">
                      {pullRequest.authorLogin}
                    </span>{" "}
                    ·{" "}
                    <span className="font-mono text-zinc-300">
                      {pullRequest.headBranch}
                    </span>{" "}
                    →{" "}
                    <span className="font-mono text-zinc-400">
                      {pullRequest.baseBranch}
                    </span>{" "}
                    · {formatDate(pullRequest.createdAt)}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {status === "ready" && totalPages > 1 ? (
        <div className="mt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-200 disabled:text-zinc-600"
          >
            Previous
          </button>
          <p className="text-sm text-zinc-500">
            Page {page} of {totalPages}
          </p>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((current) => current + 1)}
            className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-200 disabled:text-zinc-600"
          >
            Next
          </button>
        </div>
      ) : null}
    </section>
  );
}

function PullRequestDetailView({
  id,
  onBack,
}: {
  id: string;
  onBack: () => void;
}) {
  const [detail, setDetail] = useState<PullRequestDetail | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");

    void fetchPullRequest(id)
      .then((pullRequest) => {
        if (cancelled) return;
        setDetail(pullRequest);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMessage(
          error instanceof Error ? error.message : "Could not load pull request",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <section className="rounded-xl border border-white/[0.07] bg-[#11141B] p-6 shadow-sm shadow-black/30">
      <button
        type="button"
        onClick={onBack}
        className="text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
      >
        ← Back to pull requests
      </button>
      {status === "loading" ? (
        <p className="py-16 text-center text-sm text-zinc-400">
          Loading pull request…
        </p>
      ) : status === "error" || !detail ? (
        <p className="py-16 text-center text-sm text-rose-100">{message}</p>
      ) : (
        <div className="mt-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-sm text-zinc-500">#{detail.number}</p>
              <h2 className="mt-1 text-xl font-medium text-zinc-50">
                {detail.title}
              </h2>
            </div>
            <StatePill state={detail.state} />
          </div>
          <dl className="mt-6 grid gap-4 sm:grid-cols-2">
            <DetailItem label="Repository" value={detail.repositoryName} />
            <DetailItem label="Author" value={detail.authorLogin} />
            <DetailItem label="Source branch" value={detail.headBranch} />
            <DetailItem label="Target branch" value={detail.baseBranch} />
            <DetailItem label="State" value={detail.state} />
            <DetailItem label="Created" value={formatDate(detail.createdAt)} />
            <DetailItem label="Head commit" value={detail.headSha} />
          </dl>
          <div className="mt-6">
            <h3 className="text-sm text-zinc-500">Description</h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-200">
              {detail.description?.trim() || "No description"}
            </p>
          </div>
          <a
            href={detail.htmlUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-6 inline-flex text-sm text-cyan-200 hover:text-cyan-100"
          >
            Open on GitHub
          </a>
          <PullRequestReviewSection
            pullRequestId={detail.id}
            headSha={detail.headSha}
          />
        </div>
      )}
    </section>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-sm text-zinc-500">{label}</dt>
      <dd className="mt-1 break-all text-sm text-zinc-100">{value}</dd>
    </div>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        active
          ? "rounded-lg bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-950"
          : "rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300 hover:border-zinc-700"
      }
    >
      {children}
    </button>
  );
}

function StatePill({ state }: { state: string }) {
  return (
    <span
      className={
        state === "open"
          ? "shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/25"
          : "shrink-0 rounded-full bg-white/[0.05] px-2.5 py-0.5 text-xs font-medium text-zinc-300 ring-1 ring-white/[0.08]"
      }
    >
      {state}
    </span>
  );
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
