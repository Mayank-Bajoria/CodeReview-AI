import type { NavItem } from "../types/dashboard.ts";

export const navItems: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    description: "Review activity across your connected repositories.",
  },
  {
    id: "repositories",
    label: "Repositories",
    description: "GitHub repositories linked to CodeReview AI.",
  },
  {
    id: "pull-requests",
    label: "Pull Requests",
    description: "Pull requests received from connected repositories.",
  },
  {
    id: "history",
    label: "Review History",
    description: "Completed reviews and the issues they surfaced.",
  },
  {
    id: "analytics",
    label: "Analytics",
    description: "Quality trends across repositories and authors.",
  },
  {
    id: "rules",
    label: "Custom Rules",
    description: "Team rules that shape how reviews are scored.",
  },
  {
    id: "settings",
    label: "Settings",
    description: "Workspace, members, and review preferences.",
  },
];
