export type NavId =
  | "overview"
  | "repositories"
  | "pull-requests"
  | "history"
  | "analytics"
  | "rules"
  | "settings";

export type ReviewStatus =
  | "Approved"
  | "Changes requested"
  | "In review"
  | "Failed";

export type TrendTone = "positive" | "negative" | "neutral";

export type NavItem = {
  id: NavId;
  label: string;
  description: string;
};

export type SummaryStat = {
  id: string;
  label: string;
  value: string;
  suffix?: string;
  delta: string;
  tone: TrendTone;
};

export type PullRequestReview = {
  id: string;
  title: string;
  number: number;
  repository: string;
  author: string;
  initials: string;
  status: ReviewStatus;
  issuesFound: number;
  date: string;
};

export type RepositorySummary = {
  id: string;
  name: string;
  language: string;
  openPrs: number;
  latestStatus: ReviewStatus;
  updatedAt: string;
};

export type CurrentUser = {
  name: string;
  email: string;
  role: string;
  initials: string;
};

export type AppNotification = {
  id: string;
  title: string;
  detail: string;
  time: string;
};
