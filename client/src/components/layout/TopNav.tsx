import { useEffect, useRef, useState } from "react";
import type { AppNotification, CurrentUser } from "../../types/dashboard.ts";
import { BellIcon, MenuIcon, SearchIcon } from "../ui/icons.tsx";

function SearchField({
  id,
  query,
  onQueryChange,
}: {
  id: string;
  query: string;
  onQueryChange: (value: string) => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-w-0 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#11141B] px-3 py-1.5 transition focus-within:border-emerald-500/40 focus-within:ring-1 focus-within:ring-emerald-500/20"
    >
      <SearchIcon className="size-4 shrink-0 text-zinc-500" />
      <span className="sr-only">Search reviews and repositories</span>
      <input
        id={id}
        name={id}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        placeholder="Search reviews and repositories…"
        className="w-full bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
      />
    </label>
  );
}

type TopNavProps = {
  title: string;
  user: CurrentUser | null;
  notifications: AppNotification[];
  query: string;
  onQueryChange: (value: string) => void;
  onOpenSidebar: () => void;
};

export function TopNav({
  title,
  user,
  notifications,
  query,
  onQueryChange,
  onOpenSidebar,
}: TopNavProps) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: MouseEvent) {
      if (!panelRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <header className="shrink-0 border-b border-white/[0.07] bg-[#0B0D11]/85 backdrop-blur-md">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          className="grid size-9 place-items-center rounded-lg border border-white/[0.08] bg-[#11141B] text-zinc-300 transition hover:border-white/[0.15] hover:text-zinc-100 lg:hidden"
          onClick={onOpenSidebar}
          aria-label="Open navigation"
        >
          <MenuIcon />
        </button>

        <div className="min-w-0">
          <p className="text-[11px] font-medium text-zinc-500">
            Dashboard <span className="px-1 text-zinc-700">/</span> {title}
          </p>
          <h1 className="truncate text-sm font-semibold tracking-tight text-zinc-50 sm:text-base">
            {title}
          </h1>
        </div>

        <div className="ml-auto hidden w-72 lg:block xl:w-80">
          <SearchField
            id="desktop-search"
            query={query}
            onQueryChange={onQueryChange}
          />
        </div>

        <div className="relative ml-auto lg:ml-0" ref={panelRef}>
          <button
            type="button"
            className="relative grid size-9 place-items-center rounded-lg border border-white/[0.08] bg-[#11141B] text-zinc-300 transition hover:border-white/[0.15] hover:text-zinc-100"
            aria-label={
              notifications.length > 0
                ? `Notifications, ${notifications.length} unread`
                : "Notifications"
            }
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
          >
            <BellIcon />
            {notifications.length > 0 ? (
              <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-emerald-400" />
            ) : null}
          </button>
          {open ? (
            <div className="absolute right-0 z-20 mt-2 w-80 overflow-hidden rounded-xl border border-white/[0.08] bg-[#11141B] shadow-2xl shadow-black/60">
              <p className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold tracking-wide text-zinc-300 uppercase">
                Notifications
              </p>
              {notifications.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-zinc-500">
                  No notifications
                </p>
              ) : (
                <ul>
                  {notifications.map((note) => (
                    <li
                      key={note.id}
                      className="border-b border-white/[0.05] px-4 py-3 last:border-b-0"
                    >
                      <p className="text-sm text-zinc-100">{note.title}</p>
                      <p className="mt-0.5 text-sm text-zinc-400">
                        {note.detail}
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">{note.time}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        {user ? (
          <div className="grid size-9 place-items-center rounded-full bg-zinc-800/90 text-xs font-semibold text-zinc-100 ring-1 ring-white/[0.1]">
            <span className="sr-only">{user.name}</span>
            {user.initials}
          </div>
        ) : null}
      </div>
      <div className="px-4 pb-3 lg:hidden">
        <SearchField
          id="mobile-search"
          query={query}
          onQueryChange={onQueryChange}
        />
      </div>
    </header>
  );
}
