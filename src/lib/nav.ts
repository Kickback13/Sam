import type { Database } from "@/lib/db/types";

export type BusinessType = Database["public"]["Enums"]["business_type"];

export type IconName =
  | "today"
  | "dealFinder"
  | "alerts"
  | "pipeline"
  | "people"
  | "companies"
  | "properties"
  | "analyze"
  | "prospects"
  | "outreach"
  | "calendar"
  | "network"
  | "receptionist"
  | "settings"
  | "projects"
  | "requests"
  | "community"
  | "messages"
  | "reports"
  | "tasks"
  | "training";

export type CountKey = "contacts" | "companies" | "properties" | "open_deals" | "my_open_tasks";

export type NavItem = {
  key: string;
  label: string;
  /** Path segment under /w/[slug]/ */
  path: string;
  icon: IconName;
  group: string;
  countKey?: CountKey;
  /** Set for modules delivered in a later phase. */
  comingIn?: number;
};

export type ComingSoonModule = {
  key: string;
  title: string;
  phase: number;
  summary: string;
  bullets: string[];
};

const REAL_ESTATE_NAV: NavItem[] = [
  { key: "today", label: "Today", path: "today", icon: "today", group: "Home" },
  {
    key: "tasks",
    label: "My tasks",
    path: "tasks",
    icon: "tasks",
    group: "Home",
    countKey: "my_open_tasks",
  },
  {
    key: "deal-finder",
    label: "Deal Finder",
    path: "deal-finder",
    icon: "dealFinder",
    group: "Find",
  },
  { key: "alerts", label: "Alerts", path: "alerts", icon: "alerts", group: "Find" },
  {
    key: "prospects",
    label: "Prospects",
    path: "prospects",
    icon: "prospects",
    group: "Find",
  },
  {
    key: "pipeline",
    label: "Pipeline",
    path: "pipeline",
    icon: "pipeline",
    group: "Work",
    countKey: "open_deals",
  },
  {
    key: "people",
    label: "People",
    path: "people",
    icon: "people",
    group: "Work",
    countKey: "contacts",
  },
  {
    key: "companies",
    label: "Companies",
    path: "companies",
    icon: "companies",
    group: "Work",
    countKey: "companies",
  },
  {
    key: "properties",
    label: "Properties",
    path: "properties",
    icon: "properties",
    group: "Work",
    countKey: "properties",
  },
  {
    key: "analyze",
    label: "Analyze",
    path: "analyze",
    icon: "analyze",
    group: "Work",
  },
  {
    key: "outreach",
    label: "Outreach",
    path: "outreach",
    icon: "outreach",
    group: "Engage",
  },
  {
    key: "messages",
    label: "Messages",
    path: "messages",
    icon: "messages",
    group: "Engage",
  },
  {
    key: "calendar",
    label: "Calendar",
    path: "calendar",
    icon: "calendar",
    group: "Engage",
  },
  {
    key: "network",
    label: "Network",
    path: "network",
    icon: "network",
    group: "Engage",
  },
  {
    key: "receptionist",
    label: "Receptionist",
    path: "receptionist",
    icon: "receptionist",
    group: "Engage",
  },
  { key: "reports", label: "Reports", path: "reports", icon: "reports", group: "Admin" },
  { key: "training", label: "Training", path: "training", icon: "training", group: "Admin" },
  { key: "settings", label: "Settings", path: "settings", icon: "settings", group: "Admin" },
];

const CONSTRUCTION_NAV: NavItem[] = [
  { key: "today", label: "Today", path: "today", icon: "today", group: "Home" },
  {
    key: "tasks",
    label: "My tasks",
    path: "tasks",
    icon: "tasks",
    group: "Home",
    countKey: "my_open_tasks",
  },
  {
    key: "projects",
    label: "Projects",
    path: "pipeline",
    icon: "projects",
    group: "Work",
    countKey: "open_deals",
  },
  {
    key: "people",
    label: "People",
    path: "people",
    icon: "people",
    group: "Work",
    countKey: "contacts",
  },
  {
    key: "companies",
    label: "Companies",
    path: "companies",
    icon: "companies",
    group: "Work",
    countKey: "companies",
  },
  {
    key: "requests",
    label: "Requests",
    path: "requests",
    icon: "requests",
    group: "Work",
  },
  { key: "schedule", label: "Schedule", path: "schedule", icon: "calendar", group: "Work" },
  { key: "outreach", label: "Outreach", path: "outreach", icon: "outreach", group: "Engage" },
  {
    key: "community",
    label: "Community",
    path: "community",
    icon: "community",
    group: "Engage",
  },
  {
    key: "messages",
    label: "Messages",
    path: "messages",
    icon: "messages",
    group: "Engage",
  },
  {
    key: "receptionist",
    label: "Receptionist",
    path: "receptionist",
    icon: "receptionist",
    group: "Engage",
  },
  { key: "reports", label: "Reports", path: "reports", icon: "reports", group: "Admin" },
  { key: "training", label: "Training", path: "training", icon: "training", group: "Admin" },
  { key: "settings", label: "Settings", path: "settings", icon: "settings", group: "Admin" },
];

export function navFor(businessType: BusinessType): NavItem[] {
  return businessType === "construction" ? CONSTRUCTION_NAV : REAL_ESTATE_NAV;
}

/** Bottom-bar items on phones (the rest live in the "More" drawer). */
export function mobilePrimaryNav(businessType: BusinessType): NavItem[] {
  const keys =
    businessType === "construction"
      ? ["today", "projects", "people", "tasks"]
      : ["today", "pipeline", "people", "properties"];
  const items = navFor(businessType);
  return keys.map((k) => items.find((i) => i.key === k)!).filter(Boolean);
}

export function groupNav(items: NavItem[]): { group: string; items: NavItem[] }[] {
  const groups: { group: string; items: NavItem[] }[] = [];
  for (const item of items) {
    const existing = groups.find((g) => g.group === item.group);
    if (existing) existing.items.push(item);
    else groups.push({ group: item.group, items: [item] });
  }
  return groups;
}

/** Labels that change per business: a "deal" is a "project" at AZH Builders. */
export function dealNoun(businessType: BusinessType, plural = false): string {
  if (businessType === "construction") return plural ? "projects" : "project";
  return plural ? "deals" : "deal";
}

const COMING_SOON: Record<string, ComingSoonModule> = {
  requests: {
    key: "requests",
    title: "Homeowner Requests",
    phase: 8,
    summary:
      "An embeddable request form for your website that routes each job to the San Diego or Fallbrook office and books the estimate.",
    bullets: [
      "Creates the contact and a Lead in Projects",
      "Office routing by ZIP code",
      "Estimate booking",
    ],
  },
};

export function comingSoonModule(key: string, businessType: BusinessType): ComingSoonModule | null {
  const allowed = navFor(businessType).some((item) => item.path === key && item.comingIn);
  return allowed ? (COMING_SOON[key] ?? null) : null;
}
