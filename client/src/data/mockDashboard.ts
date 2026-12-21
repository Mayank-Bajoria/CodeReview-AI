import type {
  AppNotification,
  CurrentUser,
  NavItem,
  PullRequestReview,
  RepositorySummary,
  SummaryStat,
} from "../types/dashboard.ts";

export const currentUser: CurrentUser = {
  name: "Jordan Hale",
  email: "jordan@northwind.dev",
  role: "Engineering",
  initials: "JH",
};

export const navItems: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    description: "Review activity across the connected workspace.",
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

export const summaryStats: SummaryStat[] = [
  {
    id: "repositories",
    label: "Connected Repositories",
    value: "12",
    delta: "+2 this month",
    tone: "positive",
  },
  {
    id: "reviews",
    label: "Pull Requests Reviewed",
    value: "148",
    delta: "+18 this week",
    tone: "positive",
  },
  {
    id: "issues",
    label: "Issues Detected",
    value: "63",
    delta: "−9 vs last week",
    tone: "positive",
  },
  {
    id: "quality",
    label: "Average Code Quality Score",
    value: "86",
    suffix: "/100",
    delta: "+3.1 pts",
    tone: "positive",
  },
];

export const reviews: PullRequestReview[] = [
  {
    id: "pr-482",
    title: "Add idempotency keys to charge retries",
    number: 482,
    repository: "northwind/payments-api",
    author: "Priya Shah",
    initials: "PS",
    status: "Approved",
    issuesFound: 2,
    date: "Nov 5, 2026",
  },
  {
    id: "pr-119",
    title: "Fix race in webhook dispatcher",
    number: 119,
    repository: "northwind/payments-api",
    author: "Leo Martins",
    initials: "LM",
    status: "Changes requested",
    issuesFound: 7,
    date: "Nov 5, 2026",
  },
  {
    id: "pr-904",
    title: "Replace session polling with SSE",
    number: 904,
    repository: "northwind/web-console",
    author: "Amina Diallo",
    initials: "AD",
    status: "In review",
    issuesFound: 4,
    date: "Nov 4, 2026",
  },
  {
    id: "pr-77",
    title: "Guard keychain reads on cold start",
    number: 77,
    repository: "northwind/mobile-ios",
    author: "Chris Okonkwo",
    initials: "CO",
    status: "In review",
    issuesFound: 1,
    date: "Nov 4, 2026",
  },
  {
    id: "pr-256",
    title: "Pin provider versions for staging",
    number: 256,
    repository: "northwind/infra-terraform",
    author: "Elena Voss",
    initials: "EV",
    status: "Approved",
    issuesFound: 0,
    date: "Nov 3, 2026",
  },
  {
    id: "pr-61",
    title: "Batch embedding requests in the worker",
    number: 61,
    repository: "northwind/ml-inference",
    author: "Noah Feldman",
    initials: "NF",
    status: "Failed",
    issuesFound: 11,
    date: "Nov 2, 2026",
  },
];

export const repositories: RepositorySummary[] = [
  {
    id: "repo-payments",
    name: "northwind/payments-api",
    language: "TypeScript",
    openPrs: 4,
    latestStatus: "Approved",
    updatedAt: "2h ago",
  },
  {
    id: "repo-console",
    name: "northwind/web-console",
    language: "TypeScript",
    openPrs: 2,
    latestStatus: "Changes requested",
    updatedAt: "5h ago",
  },
  {
    id: "repo-ios",
    name: "northwind/mobile-ios",
    language: "Swift",
    openPrs: 1,
    latestStatus: "In review",
    updatedAt: "Yesterday",
  },
  {
    id: "repo-infra",
    name: "northwind/infra-terraform",
    language: "HCL",
    openPrs: 0,
    latestStatus: "Approved",
    updatedAt: "Nov 3",
  },
];

export const notifications: AppNotification[] = [
  {
    id: "note-1",
    title: "Review completed",
    detail: "payments-api #482 scored 91",
    time: "12m ago",
  },
  {
    id: "note-2",
    title: "Changes requested",
    detail: "web-console #904 needs a retry policy",
    time: "1h ago",
  },
  {
    id: "note-3",
    title: "Rule pack updated",
    detail: "Security baseline v3 is now active",
    time: "Yesterday",
  },
];
