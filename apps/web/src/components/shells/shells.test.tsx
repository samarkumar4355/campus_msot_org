import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { HqCampusSelector } from "./hq-campus-selector";
import {
  ADMIN_NAV,
  HQ_NAV,
  MEMBER_NAV,
  PUBLIC_FOOTER_NAV,
  PUBLIC_NAV,
  PUBLIC_SIGN_IN,
  isActive,
  visibleNav,
  type NavItem,
} from "./nav-config";
import { AdminShell, HqShell, MemberShell, PublicShell } from "./shells";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const live = (id: string, href: string): NavItem => ({
  id,
  label: `Live ${id}`,
  href,
  status: "live",
  deliveredBy: "test",
});

describe("nav config", () => {
  it("keeps the HQ campus selector disabled in server HTML until its client handler is ready", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<HqCampusSelector options={[]} selectedId={null} />);
    expect(container.querySelector("select")).toBeDisabled();
    render(<HqCampusSelector options={[]} selectedId={null} />);
    expect(screen.getByRole("combobox", { name: "Campus filter" })).toBeEnabled();
  });
  const all = [
    ...PUBLIC_NAV,
    PUBLIC_SIGN_IN,
    ...PUBLIC_FOOTER_NAV,
    ...MEMBER_NAV,
    ...ADMIN_NAV,
    ...HQ_NAV,
  ];

  it("all planned entries name their phase and delivered routes are live", () => {
    const liveIds = new Set([
      "sign-in",
      "practice",
      "events",
      "blogs",
      "campus-blogs",
      "about",
      "help",
      "privacy",
      "terms",
    ]);
    // Phase 6 ships /app; Phase 7 ships HQ structure/admins/settings; Phase 8 ships student lists.
    const liveHrefs = new Set([
      "/admin/reports",
      "/hq/reports",
      "/hq",
      "/admin",
      "/admin/followup",
      "/admin/team",
      "/admin/activity",
      "/hq/audit",
      "/admin/readiness",
      "/hq/readiness",
      "/admin/readiness/config",
      "/hq/readiness/config",
      "/hq/readiness/snapshots",
      "/hq/academics",
      "/admin/academics",
      "/admin/blogs",
      "/admin/meetings",
      "/hq/meetings",
      "/admin/products",
      "/hq/products",
      "/app/products",
      "/admin/rankings/leetcode",
      "/hq/rankings/leetcode",
      "/hq/jobs",
      "/app/open-source",
      "/app/opportunities",
      "/app/programming",
      "/admin/open-source",
      "/hq/open-source",
      "/app",
      "/app/me/profile",
      "/admin/students",
      "/hq/campuses",
      "/hq/admins",
      "/hq/students",
      "/hq/settings",
      "/admin/opportunities",
      "/hq/opportunities",
      "/admin/events",
      "/hq/events",
      "/admin/clubs",
      "/hq/clubs",
      "/events",
    ]);
    for (const item of all) {
      const live = liveIds.has(item.id) || liveHrefs.has(item.href);
      expect(item.status, item.id).toBe(live ? "live" : "planned");
      expect(item.deliveredBy.length, item.id).toBeGreaterThan(0);
    }
  });

  it("zone entries use their zone prefix and unique ids", () => {
    const zones: [readonly NavItem[], string][] = [
      [MEMBER_NAV, "/app"],
      [ADMIN_NAV, "/admin"],
      [HQ_NAV, "/hq"],
    ];
    for (const [items, prefix] of zones) {
      for (const item of items) expect(item.href.startsWith(prefix), item.href).toBe(true);
      expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    }
  });

  it("the member bottom bar has the five plan.md §15.2 tabs", () => {
    expect(MEMBER_NAV.filter((i) => !i.desktopOnly).map((i) => i.label)).toEqual([
      "Overview",
      "Programming",
      "Open Source",
      "Opportunities",
      "Me",
    ]);
  });

  it("visibleNav hides planned entries unless asked; isActive matches zone roots exactly", () => {
    const planned: NavItem = {
      id: "future",
      label: "Future",
      href: "/admin/future",
      status: "planned",
      deliveredBy: "Later phase",
    };
    const items = [live("a", "/admin/students"), ...ADMIN_NAV, planned];
    expect(visibleNav(items).map((i) => i.id)).toEqual([
      "a",
      "reports",
      "readiness-config",
      "rankings",
      "open-source",
      "overview",
      "followup",
      "activity",
      "students",
      "sgpa",
      "readiness",
      "opportunities",
      "events",
      "clubs",
      "blogs",
      "meetings",
      "products",
      "team",
    ]);
    expect(visibleNav(items, { includePlanned: true })).toHaveLength(items.length);
    expect(isActive(live("x", "/admin"), "/admin")).toBe(true);
    expect(isActive(live("x", "/admin"), "/admin/students")).toBe(false);
    expect(isActive(live("x", "/admin/students"), "/admin/students/123")).toBe(true);
    expect(isActive(live("x", "/admin/students"), "/admin/studentsx")).toBe(false);
  });
});

describe("shells", () => {
  it("PublicShell: skip link, landmarks, and no links for planned entries by default", async () => {
    const { container } = render(
      <PublicShell pathname="/">
        <h1>Home</h1>
      </PublicShell>,
    );
    expect(screen.getByRole("link", { name: "Skip to main content" })).toHaveAttribute(
      "href",
      "#main-content",
    );
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    // Skip + Practice + Events + Blogs + President Blogs + Sign In + 4 footer links = 10 live links.
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(10);
    expect(screen.getByRole("link", { name: "Student Sign In" })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: "Practice" })).toHaveAttribute("href", "/practice");
    expect(screen.getByRole("link", { name: "Events" })).toHaveAttribute("href", "/events");
    expect(screen.getByRole("link", { name: "Blogs" })).toHaveAttribute("href", "/blogs");
    expect(screen.getByRole("link", { name: "President Blogs" })).toHaveAttribute(
      "href",
      "/campus-blogs",
    );
    await expectNoSeriousAxeViolations(container);
  });

  it("PublicShell gallery mode shows planned entries as inert text and Practice/Events/Sign In as live links", () => {
    const navWithPlanned: NavItem[] = [
      ...PUBLIC_NAV,
      {
        id: "roadmaps",
        label: "Roadmaps",
        href: "/roadmaps",
        status: "planned",
        deliveredBy: "OQ-19",
      },
    ];
    render(
      <PublicShell pathname="/" includePlanned nav={navWithPlanned}>
        <p>x</p>
      </PublicShell>,
    );
    const planned = screen.getByText("Roadmaps");
    expect(planned.closest("a")).toBeNull();
    expect(planned.closest("[aria-disabled='true']")).toHaveTextContent("Roadmaps(planned)");

    expect(screen.getByRole("link", { name: "Practice" })).toHaveAttribute("href", "/practice");
    expect(screen.getByRole("link", { name: "Events" })).toHaveAttribute("href", "/events");
    expect(screen.getByRole("link", { name: "Student Sign In" })).toHaveAttribute("href", "/login");
  });

  it("MemberShell: live entries become links with aria-current, plus a bottom tab bar", async () => {
    const nav = [
      live("overview", "/app"),
      live("programming", "/app/programming"),
      { ...live("products", "/app/products"), desktopOnly: true },
    ];
    const { container } = render(
      <MemberShell pathname="/app/programming/leetcode" nav={nav}>
        <h1>Programming</h1>
      </MemberShell>,
    );
    const tabs = screen.getByRole("navigation", { name: "Portal tabs" });
    expect(tabs.className).toContain("sm:hidden");
    const current = within(tabs).getByRole("link", { name: "Live programming" });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(within(tabs).getByRole("link", { name: "Live overview" })).not.toHaveAttribute(
      "aria-current",
    );
    const portal = screen.getByRole("navigation", { name: "Portal" });
    expect(within(portal).getByRole("link", { name: "Live products" })).toBeInTheDocument();
    expect(within(tabs).queryByRole("link", { name: "Live products" })).toBeNull();
    await expectNoSeriousAxeViolations(container);
  });

  it("AdminShell: campus badge with text, sidebar nav and a keyboard-operable menu drawer", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <AdminShell
        pathname="/admin/students"
        nav={[live("students", "/admin/students")]}
        campusName="Campus A"
      >
        <h1>Students</h1>
      </AdminShell>,
    );
    expect(screen.getByText("Campus A").closest("[data-tone]")).toHaveTextContent(
      "Campus: Campus A",
    );
    expect(screen.getByRole("navigation", { name: "Campus admin navigation" })).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);

    const menuButton = screen.getByRole("button", { name: "Open menu" });
    menuButton.focus();
    await user.keyboard("{Enter}");
    const drawer = await screen.findByRole("dialog", { name: "Campus admin navigation" });
    expect(within(drawer).getByRole("link", { name: "Live students" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(menuButton).toHaveFocus();
    });
  });

  it("HqShell renders the campus-selector slot and its live nav (Campuses, Phase 7)", () => {
    render(
      <HqShell
        pathname="/hq/campuses"
        campusSelector={
          <label>
            Campus{" "}
            <select>
              <option>All campuses</option>
            </select>
          </label>
        }
      >
        <h1>HQ</h1>
      </HqShell>,
    );
    expect(screen.getByRole("combobox", { name: "Campus" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open menu" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "HQ navigation" })).getByRole("link", {
        name: "Campuses",
      }),
    ).toHaveAttribute("aria-current", "page");
  });

  it("HqShell renders no menu when there is no live nav", () => {
    render(
      <HqShell
        pathname="/hq"
        nav={[]}
        campusSelector={
          <label>
            Campus{" "}
            <select>
              <option>All campuses</option>
            </select>
          </label>
        }
      >
        <h1>HQ</h1>
      </HqShell>,
    );
    expect(screen.getByRole("combobox", { name: "Campus" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open menu" })).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
  });
});
