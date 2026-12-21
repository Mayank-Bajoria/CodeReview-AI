import { useEffect, useMemo, useState } from "react";
import { fetchCurrentUser, signOut, type AuthUser } from "./auth/github.ts";
import { DashboardLayout } from "./components/layout/DashboardLayout.tsx";
import { SectionPlaceholder } from "./components/layout/SectionPlaceholder.tsx";
import { OverviewPage } from "./components/overview/OverviewPage.tsx";
import { ReviewHistoryPage } from "./components/history/ReviewHistoryPage.tsx";
import { PullRequestsPage } from "./components/pullRequests/PullRequestsPage.tsx";
import { RepositoriesPage } from "./components/repositories/RepositoriesPage.tsx";
import {
  currentUser,
  navItems,
  notifications,
  repositories,
  reviews,
  summaryStats,
} from "./data/mockDashboard.ts";
import type { NavId } from "./types/dashboard.ts";

function matchesQuery(values: string[], query: string) {
  return values.some((value) => value.toLowerCase().includes(query));
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavId>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authNotice, setAuthNotice] = useState("");

  // When the user clicks "View PR" on the history page we store the PR id
  // here so PullRequestsPage can open its detail view immediately.
  const [pendingPrId, setPendingPrId] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth") === "failed") {
      setAuthNotice("GitHub sign-in did not finish. Try again.");
    }

    void fetchCurrentUser()
      .then(setAuthUser)
      .catch(() => {
        setAuthNotice("Could not check whether you are signed in.");
      });
  }, []);

  const page = navItems.find((item) => item.id === activeNav) ?? navItems[0];
  const displayUser = authUser
    ? {
        name: authUser.name ?? authUser.login,
        email: authUser.email ?? authUser.login,
        role: "GitHub",
        initials: authUser.login.slice(0, 2).toUpperCase(),
      }
    : currentUser;

  async function handleSignOut() {
    try {
      await signOut();
      setAuthUser(null);
    } catch {
      setAuthNotice("Sign out failed. Try again.");
    }
  }

  const normalizedQuery = query.trim().toLowerCase();

  const visibleReviews = useMemo(() => {
    if (!normalizedQuery) return reviews;
    return reviews.filter((review) =>
      matchesQuery(
        [review.title, review.repository, review.author, review.status],
        normalizedQuery,
      ),
    );
  }, [normalizedQuery]);

  const visibleRepositories = useMemo(() => {
    if (!normalizedQuery) return repositories;
    return repositories.filter((repository) =>
      matchesQuery(
        [repository.name, repository.language, repository.latestStatus],
        normalizedQuery,
      ),
    );
  }, [normalizedQuery]);

  /**
   * Called by ReviewHistoryPage when the user clicks "View PR".
   * Navigates to the Pull Requests section and pre-selects the given PR id.
   */
  function handleNavigateToPr(nav: NavId, pullRequestId: string) {
    setPendingPrId(pullRequestId);
    setActiveNav(nav);
  }

  // Once we have navigated away from the history section clear the pending id
  // only when the user themselves navigate (not when we set it above).
  function handleNavigate(id: NavId) {
    if (id !== "pull-requests") {
      setPendingPrId(null);
    }
    setActiveNav(id);
  }

  return (
    <DashboardLayout
      user={displayUser}
      notifications={notifications}
      navItems={navItems}
      activeNav={activeNav}
      pageTitle={page.label}
      query={query}
      sidebarOpen={sidebarOpen}
      onQueryChange={setQuery}
      onNavigate={handleNavigate}
      onSidebarOpenChange={setSidebarOpen}
      signedIn={authUser !== null}
      onSignOut={() => {
        void handleSignOut();
      }}
    >
      {authNotice ? (
        <p className="mb-4 rounded-lg border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
          {authNotice}
        </p>
      ) : null}
      {activeNav === "overview" ? (
        <OverviewPage
          stats={summaryStats}
          reviews={visibleReviews}
          repositories={visibleRepositories}
          query={query.trim()}
        />
      ) : activeNav === "repositories" ? (
        <RepositoriesPage signedIn={authUser !== null} query={query} />
      ) : activeNav === "pull-requests" ? (
        <PullRequestsPage
          signedIn={authUser !== null}
          query={query}
          initialSelectedPrId={pendingPrId}
        />
      ) : activeNav === "history" ? (
        <ReviewHistoryPage
          signedIn={authUser !== null}
          onNavigateToPr={handleNavigateToPr}
        />
      ) : (
        <SectionPlaceholder title={page.label} description={page.description} />
      )}
    </DashboardLayout>
  );
}
