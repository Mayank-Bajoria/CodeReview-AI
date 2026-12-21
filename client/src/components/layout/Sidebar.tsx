import { githubSignInUrl } from "../../auth/github.ts";
import type { CurrentUser, NavId, NavItem } from "../../types/dashboard.ts";
import {
  AnalyticsIcon,
  HistoryIcon,
  LogoMark,
  OverviewIcon,
  PullRequestsIcon,
  RepositoriesIcon,
  RulesIcon,
  SettingsIcon,
} from "../ui/icons.tsx";

const navIcons = {
  overview: OverviewIcon,
  repositories: RepositoriesIcon,
  "pull-requests": PullRequestsIcon,
  history: HistoryIcon,
  analytics: AnalyticsIcon,
  rules: RulesIcon,
  settings: SettingsIcon,
} as const;

type SidebarProps = {
  user: CurrentUser | null;
  workspaceLabel: string;
  items: NavItem[];
  activeNav: NavId;
  open: boolean;
  signedIn: boolean;
  onSignOut: () => void;
  onNavigate: (id: NavId) => void;
};

export function Sidebar({
  user,
  workspaceLabel,
  items,
  activeNav,
  open,
  signedIn,
  onSignOut,
  onNavigate,
}: SidebarProps) {
  return (
    <aside
      className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/[0.07] bg-[#0D1016] transition-transform duration-200 lg:static lg:translate-x-0 ${
        open ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      <div className="flex h-16 items-center gap-3 border-b border-white/[0.07] px-5">
        <span className="grid size-8 place-items-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/25">
          <LogoMark />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold tracking-tight text-zinc-50">
            CodeReview AI
          </p>
          <p className="truncate text-xs text-zinc-500">{workspaceLabel}</p>
        </div>
      </div>

      <nav
        className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
        aria-label="Primary"
      >
        <p className="px-3 pb-1.5 text-[11px] font-medium tracking-wider text-zinc-500 uppercase">
          Workspace
        </p>
        {items.map((item) => {
          const Icon = navIcons[item.id];
          const active = item.id === activeNav;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? "page" : undefined}
              className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-all duration-150 ${
                active
                  ? "bg-white/[0.07] text-zinc-50 ring-1 ring-white/[0.08] shadow-sm shadow-black/20"
                  : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
              }`}
            >
              <Icon
                className={
                  active
                    ? "size-4 text-emerald-400 transition-colors"
                    : "size-4 text-zinc-500 transition-colors group-hover:text-zinc-300"
                }
              />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-white/[0.07] p-3">
        {user ? (
          <div className="flex items-center gap-3 rounded-lg bg-white/[0.02] px-2.5 py-2 ring-1 ring-white/[0.05]">
            <span className="relative grid size-9 shrink-0 place-items-center rounded-full bg-zinc-800 text-xs font-semibold text-zinc-100 ring-1 ring-white/10">
              {user.initials}
              <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0D1016]" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-zinc-100">
                {user.name}
              </p>
              <p className="truncate text-xs text-zinc-500">{user.email}</p>
            </div>
          </div>
        ) : null}
        {signedIn ? (
          <button
            type="button"
            onClick={onSignOut}
            className="mt-2.5 w-full rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-white/[0.15] hover:bg-white/[0.06] hover:text-zinc-100"
          >
            Sign out
          </button>
        ) : (
          <a
            href={githubSignInUrl}
            className="flex w-full items-center justify-center rounded-lg bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-950 transition hover:bg-white"
          >
            Sign in with GitHub
          </a>
        )}
      </div>
    </aside>
  );
}
