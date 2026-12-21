import type { ReactNode } from "react";
import type {
  AppNotification,
  CurrentUser,
  NavId,
  NavItem,
} from "../../types/dashboard.ts";
import { Sidebar } from "./Sidebar.tsx";
import { TopNav } from "./TopNav.tsx";

type DashboardLayoutProps = {
  user: CurrentUser | null;
  workspaceLabel: string;
  notifications: AppNotification[];
  navItems: NavItem[];
  activeNav: NavId;
  pageTitle: string;
  query: string;
  sidebarOpen: boolean;
  onQueryChange: (value: string) => void;
  onNavigate: (id: NavId) => void;
  onSidebarOpenChange: (open: boolean) => void;
  signedIn: boolean;
  onSignOut: () => void;
  children: ReactNode;
};

export function DashboardLayout({
  user,
  workspaceLabel,
  notifications,
  navItems,
  activeNav,
  pageTitle,
  query,
  sidebarOpen,
  onQueryChange,
  onNavigate,
  onSidebarOpenChange,
  signedIn,
  onSignOut,
  children,
}: DashboardLayoutProps) {
  return (
    <div className="flex h-screen overflow-hidden bg-[#0B0D11] text-zinc-100">
      {sidebarOpen ? (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-black/70 backdrop-blur-xs lg:hidden"
          aria-label="Close navigation"
          onClick={() => onSidebarOpenChange(false)}
        />
      ) : null}
      <Sidebar
        user={user}
        workspaceLabel={workspaceLabel}
        items={navItems}
        activeNav={activeNav}
        open={sidebarOpen}
        signedIn={signedIn}
        onSignOut={onSignOut}
        onNavigate={(id) => {
          onNavigate(id);
          onSidebarOpenChange(false);
        }}
      />
      <div className="flex min-w-0 flex-1 flex-col bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.035),_transparent_55%)]">
        <TopNav
          title={pageTitle}
          user={user}
          notifications={notifications}
          query={query}
          onQueryChange={onQueryChange}
          onOpenSidebar={() => onSidebarOpenChange(true)}
        />
        <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto w-full max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
