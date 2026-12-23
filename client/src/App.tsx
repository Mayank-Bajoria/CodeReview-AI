import { useEffect, useState } from "react";
import { fetchCurrentUser, signOut, type AuthUser } from "./auth/github.ts";
import { DashboardLayout } from "./components/layout/DashboardLayout.tsx";
import { SectionPlaceholder } from "./components/layout/SectionPlaceholder.tsx";
import { AnalyticsPage } from "./components/analytics/AnalyticsPage.tsx";
import { OverviewPage } from "./components/overview/OverviewPage.tsx";
import { ReviewHistoryPage } from "./components/history/ReviewHistoryPage.tsx";
import { PullRequestsPage } from "./components/pullRequests/PullRequestsPage.tsx";
import { RepositoriesPage } from "./components/repositories/RepositoriesPage.tsx";
import { CustomRulesPage } from "./components/rules/CustomRulesPage.tsx";
import { SettingsPage } from "./components/settings/SettingsPage.tsx";
import {
  navItems,
} from "./data/mockDashboard.ts";
import type { CurrentUser, NavId } from "./types/dashboard.ts";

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
  const displayUser: CurrentUser | null = authUser
    ? {
        name: authUser.name ?? authUser.login,
        email: authUser.email ?? authUser.login,
        role: "GitHub",
        initials: authUser.login.slice(0, 2).toUpperCase(),
      }
    : null;
  const workspaceLabel = authUser ? `@${authUser.login}` : "GitHub PR Reviewer";

  async function handleSignOut() {
    try {
      await signOut();
      setAuthUser(null);
    } catch {
      setAuthNotice("Sign out failed. Try again.");
    }
  }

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
      workspaceLabel={workspaceLabel}
      notifications={[]}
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
        <OverviewPage signedIn={authUser !== null} query={query} />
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
      ) : activeNav === "analytics" ? (
        <AnalyticsPage signedIn={authUser !== null} />
      ) : activeNav === "rules" ? (
        <CustomRulesPage signedIn={authUser !== null} />
      ) : activeNav === "settings" ? (
        <SettingsPage
          signedIn={authUser !== null}
          onSignOut={() => {
            void handleSignOut();
          }}
        />
      ) : (
        <SectionPlaceholder title={page.label} description={page.description} />
      )}
    </DashboardLayout>
  );
}
