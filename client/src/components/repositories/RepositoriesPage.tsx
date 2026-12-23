import { useEffect, useRef, useState } from "react";
import {
  connectGithubRepository,
  fetchGithubRepositories,
  githubSignInUrl,
  syncRepositoryPullRequests,
  type GithubRepository,
  type PullRequestSyncResult,
} from "../../auth/github.ts";

type RepositoriesPageProps = {
  signedIn: boolean;
  query: string;
};

export function RepositoriesPage({ signedIn, query }: RepositoriesPageProps) {
  const [repositories, setRepositories] = useState<GithubRepository[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [message, setMessage] = useState("");
  const [connectingId, setConnectingId] = useState<number | null>(null);
  const [connectError, setConnectError] = useState<{
    id: number;
    message: string;
  } | null>(null);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<{
    id: number;
    message: string;
  } | null>(null);
  const [syncResult, setSyncResult] = useState<{
    id: number;
    counts: PullRequestSyncResult;
  } | null>(null);
  const syncingRef = useRef<number | null>(null);

  async function syncPullRequests(githubId: number) {
    if (syncingRef.current !== null) return;
    syncingRef.current = githubId;
    setSyncingId(githubId);
    setSyncError(null);
    setSyncResult(null);

    try {
      const counts = await syncRepositoryPullRequests(githubId);
      setSyncResult({ id: githubId, counts });
      try {
        const items = await fetchGithubRepositories();
        setRepositories(items);
      } catch {
        setSyncError({
          id: githubId,
          message:
            "Pull requests were synced, but the repository list could not be refreshed.",
        });
      }
    } catch (error: unknown) {
      setSyncError({
        id: githubId,
        message:
          error instanceof Error
            ? error.message
            : "Could not sync pull requests",
      });
    } finally {
      syncingRef.current = null;
      setSyncingId(null);
    }
  }

  async function connectRepository(githubId: number) {
    setConnectingId(githubId);
    setConnectError(null);

    try {
      await connectGithubRepository(githubId);
      setRepositories((current) =>
        current.map((repository) =>
          repository.id === githubId
            ? { ...repository, connected: true }
            : repository,
        ),
      );
    } catch (error: unknown) {
      setConnectError({
        id: githubId,
        message:
          error instanceof Error
            ? error.message
            : "Could not connect repository",
      });
    } finally {
      setConnectingId(null);
    }
  }

  useEffect(() => {
    if (!signedIn) {
      setRepositories([]);
      setStatus("idle");
      setMessage("");
      return;
    }

    let cancelled = false;
    setStatus("loading");

    void fetchGithubRepositories()
      .then((items) => {
        if (cancelled) return;
        setRepositories(items);
        setStatus("ready");
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMessage(
          error instanceof Error
            ? error.message
            : "Could not load GitHub repositories",
        );
        setStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  if (!signedIn) {
    return (
      <section className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
        <h2 className="text-xl font-medium tracking-tight text-zinc-50">
          Repositories
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-zinc-400">
          Sign in with GitHub to see the repositories this account can access.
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

  if (status === "loading" || status === "idle") {
    return (
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-50">
            GitHub repositories
          </h2>
          <p className="mt-1 text-sm text-zinc-500">
            Loading repositories…
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-52 animate-pulse rounded-xl border border-white/[0.06] bg-[#11141B]"
            />
          ))}
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className="rounded-xl border border-rose-400/30 bg-rose-400/10 px-6 py-16 text-center">
        <h2 className="text-xl font-medium tracking-tight text-zinc-50">
          Repositories
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-rose-100">
          {message}
        </p>
      </section>
    );
  }

  const normalized = query.trim().toLowerCase();
  const visible = normalized
    ? repositories.filter((repository) =>
        [repository.fullName, repository.description ?? "", repository.language ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(normalized),
      )
    : repositories;

  return (
    <section>
      <div className="mb-5">
        <h2 className="text-lg font-semibold tracking-tight text-zinc-50">
          GitHub repositories
        </h2>
        <p className="mt-1 text-sm text-zinc-500">
          Repositories this signed-in account can access.
        </p>
      </div>
      {visible.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/[0.1] bg-[#11141B]/40 px-5 py-10 text-center text-sm text-zinc-500">
          {repositories.length === 0
            ? "No GitHub repositories are available to this account."
            : `No repositories match “${query.trim()}”.`}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((repository) => (
            <article
              key={repository.id}
              className="flex flex-col rounded-xl border border-white/[0.07] bg-[#11141B] p-5 shadow-sm shadow-black/30 transition-all duration-150 hover:border-white/[0.14] hover:bg-[#141821]"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="truncate font-mono text-sm leading-5 font-medium text-zinc-100">
                  <a
                    href={repository.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="transition-colors hover:text-emerald-300"
                  >
                    {repository.fullName}
                  </a>
                </h3>
                <span className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-xs font-medium text-zinc-300">
                  {repository.private ? "Private" : "Public"}
                </span>
              </div>
              <p className="mt-3 line-clamp-2 min-h-10 text-sm text-zinc-400">
                {repository.description ?? "No description"}
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-white/[0.05] bg-black/20 p-3 text-xs">
                <div>
                  <dt className="text-zinc-500">Language</dt>
                  <dd className="mt-0.5 font-medium text-zinc-200">
                    {repository.language ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Default branch</dt>
                  <dd className="mt-0.5 font-mono text-zinc-200">
                    {repository.defaultBranch ?? "—"}
                  </dd>
                </div>
              </dl>
              <p className="mt-3.5 text-xs text-zinc-500">
                Updated {formatUpdated(repository.updatedAt)}
              </p>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/[0.05] pt-3.5">
                <span
                  className={
                    repository.connected
                      ? "inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300"
                      : "text-xs text-zinc-500"
                  }
                >
                  {repository.connected ? (
                    <span className="size-1.5 rounded-full bg-emerald-400" />
                  ) : null}
                  {repository.connected ? "Connected" : "Not connected"}
                </span>
                {repository.connected ? (
                  <button
                    type="button"
                    disabled={syncingId !== null}
                    onClick={() => void syncPullRequests(repository.id)}
                    className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-white disabled:cursor-default disabled:bg-zinc-800 disabled:text-zinc-400"
                  >
                    {syncingId === repository.id
                      ? "Syncing…"
                      : "Sync Pull Requests"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={connectingId === repository.id}
                    onClick={() => void connectRepository(repository.id)}
                    className="rounded-lg bg-zinc-100 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-white disabled:cursor-default disabled:bg-zinc-800 disabled:text-zinc-400"
                  >
                    {connectingId === repository.id
                      ? "Connecting…"
                      : "Connect repository"}
                  </button>
                )}
              </div>
              {syncResult?.id === repository.id ? (
                <p className="mt-3 text-xs leading-5 text-cyan-100">
                  Fetched {syncResult.counts.fetched}, created{" "}
                  {syncResult.counts.created}, updated {syncResult.counts.updated}.
                </p>
              ) : null}
              {syncError?.id === repository.id ? (
                <p className="mt-3 text-xs leading-5 text-rose-200">
                  {syncError.message}
                </p>
              ) : null}
              {connectError?.id === repository.id ? (
                <p className="mt-3 text-xs leading-5 text-rose-200">
                  {connectError.message}
                </p>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function formatUpdated(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
