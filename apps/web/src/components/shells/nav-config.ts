/**
 * Navigation config for the four shells (plan.md §5). Convention:
 *
 * - Every entry starts as `status: "planned"` with the phase that delivers it in `deliveredBy`.
 * - The phase that builds the route flips it to `"live"` in the same change. Shells render only
 *   live entries as links, so there are never dead links (Prompt 3.4).
 * - Planned entries are visible only in the /dev gallery (`includePlanned`), as inert labelled text.
 *
 * Order here is display order. Routes follow plan.md §5.2–§5.5.
 */

export type NavStatus = "live" | "planned";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  status: NavStatus;
  /** Which phase or module makes this entry live (documentation for later phases). */
  deliveredBy: string;
  /** Left out of the phone bottom tab bar, which keeps the five plan.md §15.2 tabs. */
  desktopOnly?: boolean;
}

export const PUBLIC_NAV: readonly NavItem[] = [
  {
    id: "practice",
    label: "Practice",
    href: "/practice",
    status: "live",
    deliveredBy: "Interview Practice (public track catalogue)",
  },
  { id: "events", label: "Events", href: "/events", status: "live", deliveredBy: "Phase 19" },
  { id: "blogs", label: "Blogs", href: "/blogs", status: "live", deliveredBy: "Blog" },
  {
    id: "campus-blogs",
    label: "President Blogs",
    href: "/campus-blogs",
    status: "live",
    deliveredBy: "President blogs (2026-12)",
  },
];

/** The header's call to action. */
export const PUBLIC_SIGN_IN: NavItem = {
  id: "sign-in",
  label: "Student Sign In",
  href: "/login",
  status: "live",
  deliveredBy: "Phase 4",
};

export const PUBLIC_FOOTER_NAV: readonly NavItem[] = [
  { id: "about", label: "About", href: "/about", status: "live", deliveredBy: "Phase 5" },
  { id: "help", label: "Help", href: "/help", status: "live", deliveredBy: "Phase 5" },
  { id: "privacy", label: "Privacy", href: "/privacy", status: "live", deliveredBy: "Phase 5" },
  { id: "terms", label: "Terms", href: "/terms", status: "live", deliveredBy: "Phase 5" },
];

/**
 * Student portal. On phones the entries without `desktopOnly` are the bottom tab bar: the five
 * plan.md §15.2 tabs. Products is reached there from the Overview page.
 */
export const MEMBER_NAV: readonly NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    href: "/app",
    status: "live",
    deliveredBy: "Phase 6 (member home; dashboard content Phase 17)",
  },
  {
    id: "programming",
    label: "Programming",
    href: "/app/programming",
    status: "live",
    deliveredBy: "Phase 14",
  },
  {
    id: "open-source",
    label: "Open Source",
    href: "/app/open-source",
    status: "live",
    deliveredBy: "Phase 12",
  },
  {
    id: "opportunities",
    label: "Opportunities",
    href: "/app/opportunities",
    status: "live",
    deliveredBy: "Phase 18",
  },
  {
    id: "products",
    label: "Products",
    href: "/app/products",
    status: "live",
    deliveredBy: "Products (2026-12)",
    desktopOnly: true,
  },
  { id: "me", label: "Me", href: "/app/me/profile", status: "live", deliveredBy: "Phase 10" },
];

export const ADMIN_NAV: readonly NavItem[] = [
  {
    id: "reports",
    label: "Reports",
    href: "/admin/reports",
    status: "live",
    deliveredBy: "Phase 22",
  },
  {
    id: "readiness-config",
    label: "Readiness configuration",
    href: "/admin/readiness/config",
    status: "live",
    deliveredBy: "Phase 16",
  },
  {
    id: "rankings",
    label: "Rankings",
    href: "/admin/rankings/leetcode",
    status: "live",
    deliveredBy: "Phase 14",
  },
  {
    id: "open-source",
    label: "Open Source",
    href: "/admin/open-source",
    status: "live",
    deliveredBy: "Phase 12",
  },
  { id: "overview", label: "Overview", href: "/admin", status: "live", deliveredBy: "Phase 21" },
  {
    id: "followup",
    label: "Follow-up",
    href: "/admin/followup",
    status: "live",
    deliveredBy: "Phase 21",
  },
  {
    id: "activity",
    label: "Activity",
    href: "/admin/activity",
    status: "live",
    deliveredBy: "Phase 21",
  },
  {
    id: "students",
    label: "Students",
    href: "/admin/students",
    status: "live",
    deliveredBy: "Phase 8 (Prompt 8.2)",
  },
  {
    id: "sgpa",
    label: "SGPA",
    href: "/admin/academics",
    status: "live",
    deliveredBy: "Campus manager SGPA (2026-12)",
  },

  {
    id: "readiness",
    label: "Readiness",
    href: "/admin/readiness",
    status: "live",
    deliveredBy: "Phase 17",
  },
  {
    id: "opportunities",
    label: "Opportunities",
    href: "/admin/opportunities",
    status: "live",
    deliveredBy: "Phase 18",
  },
  {
    id: "events",
    label: "Events",
    href: "/admin/events",
    status: "live",
    deliveredBy: "Phase 19",
  },
  {
    id: "clubs",
    label: "Clubs",
    href: "/admin/clubs",
    status: "live",
    deliveredBy: "Phase 19",
  },
  {
    id: "blogs",
    label: "Blogs",
    href: "/admin/blogs",
    status: "live",
    deliveredBy: "President blogs (2026-12)",
  },
  {
    id: "meetings",
    label: "Presidents' meeting",
    href: "/admin/meetings",
    status: "live",
    deliveredBy: "Weekly presidents' meeting (2026-12)",
  },
  {
    id: "products",
    label: "Products",
    href: "/admin/products",
    status: "live",
    deliveredBy: "Products (2026-12)",
  },
  { id: "team", label: "Team", href: "/admin/team", status: "live", deliveredBy: "Phase 21" },
];

export const HQ_NAV: readonly NavItem[] = [
  { id: "reports", label: "Reports", href: "/hq/reports", status: "live", deliveredBy: "Phase 22" },
  {
    id: "opportunities",
    label: "Opportunities",
    href: "/hq/opportunities",
    status: "live",
    deliveredBy: "Phase 18",
  },
  {
    id: "events",
    label: "Events",
    href: "/hq/events",
    status: "live",
    deliveredBy: "Phase 19",
  },
  {
    id: "clubs",
    label: "Clubs",
    href: "/hq/clubs",
    status: "live",
    deliveredBy: "Phase 19",
  },
  {
    id: "readiness",
    label: "Readiness",
    href: "/hq/readiness",
    status: "live",
    deliveredBy: "Phase 17",
  },
  {
    id: "readiness-snapshots",
    label: "Quarterly snapshots",
    href: "/hq/readiness/snapshots",
    status: "live",
    deliveredBy: "Phase 17",
  },
  {
    id: "readiness-config",
    label: "Readiness configuration",
    href: "/hq/readiness/config",
    status: "live",
    deliveredBy: "Phase 16",
  },
  {
    id: "academics",
    label: "SGPA",
    href: "/hq/academics",
    status: "live",
    deliveredBy: "Phase 15",
  },
  {
    id: "rankings",
    label: "Rankings",
    href: "/hq/rankings/leetcode",
    status: "live",
    deliveredBy: "Phase 14",
  },

  {
    id: "open-source",
    label: "Open Source",
    href: "/hq/open-source",
    status: "live",
    deliveredBy: "Phase 12",
  },
  {
    id: "jobs",
    label: "Jobs",
    href: "/hq/jobs",
    status: "live",
    deliveredBy: "Phase 11 (Prompt 11.2)",
  },
  {
    id: "meetings",
    label: "Presidents' meeting",
    href: "/hq/meetings",
    status: "live",
    deliveredBy: "Weekly presidents' meeting (2026-12)",
  },
  {
    id: "products",
    label: "Products",
    href: "/hq/products",
    status: "live",
    deliveredBy: "Products (2026-12)",
  },

  { id: "overview", label: "Overview", href: "/hq", status: "live", deliveredBy: "Phase 22" },
  {
    id: "campuses",
    label: "Campuses",
    href: "/hq/campuses",
    status: "live",
    deliveredBy: "Phase 7 (Prompt 7.2)",
  },
  {
    id: "admins",
    label: "Admins",
    href: "/hq/admins",
    status: "live",
    deliveredBy: "Phase 7 (Prompt 7.3)",
  },
  {
    id: "students",
    label: "Students",
    href: "/hq/students",
    status: "live",
    deliveredBy: "Phase 8 (Prompt 8.2)",
  },
  {
    id: "settings",
    label: "Settings",
    href: "/hq/settings",
    status: "live",
    deliveredBy: "Phase 7 (Prompt 7.4)",
  },
  {
    id: "audit",
    label: "Audit log",
    href: "/hq/audit",
    status: "live",
    deliveredBy: "Phase 21",
  },
];

/** Entries a shell should render: live ones, plus planned ones only when asked (dev gallery). */
export function visibleNav(
  items: readonly NavItem[],
  opts: { includePlanned?: boolean } = {},
): NavItem[] {
  return items.filter((item) => item.status === "live" || opts.includePlanned === true);
}

/** True when `pathname` is the item's route or below it (exact match for zone roots). */
export function isActive(item: NavItem, pathname: string): boolean {
  const zoneRoots = ["/app", "/admin", "/hq", "/"];
  if (zoneRoots.includes(item.href)) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
