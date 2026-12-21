import type { ReactNode } from "react";

type IconProps = {
  className?: string;
};

function IconBase({
  className = "size-4",
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function LogoMark({ className = "size-4" }: IconProps) {
  return (
    <IconBase className={className}>
      <path d="M8 7 4 12l4 5" />
      <path d="m16 7 4 5-4 5" />
      <path d="m13 5-2 14" />
    </IconBase>
  );
}

export function OverviewIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </IconBase>
  );
}

export function RepositoriesIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <path d="M4 7.5 12 4l8 3.5v9L12 20l-8-3.5z" />
      <path d="M12 11.5 20 8" />
      <path d="M12 11.5V20" />
      <path d="M12 11.5 4 8" />
    </IconBase>
  );
}

export function PullRequestsIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <circle cx="6" cy="6" r="2.25" />
      <circle cx="6" cy="18" r="2.25" />
      <circle cx="18" cy="12" r="2.25" />
      <path d="M6 8.25v7.5" />
      <path d="M8.1 6.8A6 6 0 0 1 15.7 10" />
    </IconBase>
  );
}

export function HistoryIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4.5l3 2" />
    </IconBase>
  );
}

export function AnalyticsIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <path d="M4 19h16" />
      <path d="M7 16V9" />
      <path d="M12 16V5" />
      <path d="M17 16v-4" />
    </IconBase>
  );
}

export function RulesIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h10" />
      <circle cx="15" cy="7" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function SettingsIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2" />
      <path d="M12 18.3v2.2" />
      <path d="M3.5 12h2.2" />
      <path d="M18.3 12h2.2" />
      <path d="m6 6 1.6 1.6" />
      <path d="m16.4 16.4 1.6 1.6" />
      <path d="m18 6-1.6 1.6" />
      <path d="m7.6 16.4-1.6 1.6" />
    </IconBase>
  );
}

export function SearchIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </IconBase>
  );
}

export function BellIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <path d="M6 9.5a6 6 0 1 1 12 0c0 4 1.2 5.2 1.8 6H4.2c.6-.8 1.8-2 1.8-6Z" />
      <path d="M10 18.5a2 2 0 0 0 4 0" />
    </IconBase>
  );
}

export function MenuIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </IconBase>
  );
}

export function IssuesIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4.5" />
      <path d="M12 16.5h.01" />
    </IconBase>
  );
}

export function QualityIcon({ className }: IconProps) {
  return (
    <IconBase className={className}>
      <path d="m12 3 2.2 4.6 5 .7-3.6 3.5.9 5.1L12 14.8 7.5 17l.9-5.1L4.8 8.3l5-.7Z" />
    </IconBase>
  );
}
