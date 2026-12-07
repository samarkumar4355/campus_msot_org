"use client";

import { Button } from "../ui/button";
import { MenuIcon } from "../ui/icons";
import { Drawer } from "../ui/modal";
import { StatusChip } from "../ui/status-chip";
import {
  ADMIN_NAV,
  HQ_NAV,
  MEMBER_NAV,
  PUBLIC_FOOTER_NAV,
  PUBLIC_NAV,
  PUBLIC_SIGN_IN,
  visibleNav,
  type NavItem,
} from "./nav-config";
import { Brand, NavLink, SkipLink } from "./nav-link";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Layout shells for the four zones (plan.md §5.1, §15.1–§15.2). In Phase 3 they render only in the
 * /dev gallery; the phases that build /app, /admin and /hq mount them in those zones' layouts.
 * Every shell has a skip link, landmarks (header, nav, main, footer) and `main#main-content`.
 */

interface ShellBaseProps {
  children: ReactNode;
  /** Current pathname, for aria-current (layouts pass usePathname()). */
  pathname: string;
  /** Gallery only: also show planned nav entries as inert labelled text. */
  includePlanned?: boolean;
  /** Override the nav config (gallery samples, tests). */
  nav?: readonly NavItem[];
}

function Main({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <main id="main-content" tabIndex={-1} className={cn("min-w-0 flex-1 outline-none", className)}>
      {children}
    </main>
  );
}

const linkClasses =
  "rounded-control px-2 py-1.5 text-sm text-text-muted hover:bg-surface-sunken hover:text-foreground";

// ---------------------------------------------------------------- Public

export function PublicShell({
  children,
  pathname,
  includePlanned,
  nav = PUBLIC_NAV,
  account,
}: ShellBaseProps & { account?: ReactNode }) {
  const items = visibleNav(nav, { includePlanned });
  const signIn = visibleNav([PUBLIC_SIGN_IN], { includePlanned })[0];
  const footer = visibleNav(PUBLIC_FOOTER_NAV, { includePlanned });
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="border-b border-border-subtle bg-nav-bg backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Brand />
          <div className="flex flex-wrap items-center gap-2">
            {items.length > 0 ? (
              <nav aria-label="Main">
                <ul className="flex flex-wrap gap-1">
                  {items.map((item) => (
                    <li key={item.id}>
                      <NavLink item={item} pathname={pathname} className={linkClasses} />
                    </li>
                  ))}
                </ul>
              </nav>
            ) : null}
            {account ??
              (signIn ? (
                <NavLink
                  item={signIn}
                  pathname={pathname}
                  className="rounded-control bg-primary-solid px-3 py-1.5 text-sm font-medium text-on-primary hover:bg-primary-solid-hover"
                  activeClassName="text-on-primary underline underline-offset-4"
                />
              ) : null)}
          </div>
        </div>
      </header>
      <Main className="mx-auto w-full max-w-[1280px] px-4 py-6">{children}</Main>
      <footer className="border-t border-border-subtle">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm text-text-muted">
          <p>Campus MSOT · Mirai School of Technology</p>
          {footer.length > 0 ? (
            <nav aria-label="Footer">
              <ul className="flex flex-wrap gap-3">
                {footer.map((item) => (
                  <li key={item.id}>
                    <NavLink item={item} pathname={pathname} className="hover:text-foreground" />
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- Member

export function MemberShell({
  children,
  pathname,
  includePlanned,
  nav = MEMBER_NAV,
  account,
}: ShellBaseProps & { account?: ReactNode }) {
  const items = visibleNav(nav, { includePlanned });
  const tabs = items.filter((item) => !item.desktopOnly);
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="sticky top-0 z-30 border-b border-border-subtle bg-nav-bg backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Brand />
          {items.length > 0 ? (
            <nav
              aria-label="Portal"
              className="order-last hidden w-full sm:block lg:order-none lg:w-auto"
            >
              <ul className="flex flex-wrap gap-1">
                {items.map((item) => (
                  <li key={item.id}>
                    <NavLink item={item} pathname={pathname} className={linkClasses} />
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
          {account}
        </div>
      </header>
      {/* Bottom padding keeps content clear of the fixed tab bar on mobile. */}
      <Main
        className={cn(
          "mx-auto w-full max-w-[1280px] px-4 py-6",
          items.length > 0 && "pb-24 sm:pb-6",
        )}
      >
        {children}
      </Main>
      {tabs.length > 0 ? (
        <nav
          aria-label="Portal tabs"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border-subtle bg-surface-raised sm:hidden"
        >
          <ul
            className="grid"
            style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
          >
            {tabs.map((item) => (
              <li key={item.id} className="min-w-0">
                <NavLink
                  item={item}
                  pathname={pathname}
                  className="flex min-h-12 flex-col items-center justify-center px-1 py-2 text-center text-xs leading-tight text-text-muted"
                  activeClassName="border-t-2 border-accent-text"
                />
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Admin and HQ (sidebar shells)

function SidebarNav({
  items,
  pathname,
  label,
}: {
  items: readonly NavItem[];
  pathname: string;
  label: string;
}) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-col gap-0.5">
        {items.map((item) => (
          <li key={item.id}>
            <NavLink
              item={item}
              pathname={pathname}
              className="block rounded-control px-3 py-2 text-sm text-text-muted hover:bg-surface-sunken hover:text-foreground"
              activeClassName="bg-surface-sunken border-l-2 border-accent-text"
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SidebarShell({
  children,
  pathname,
  items,
  zoneLabel,
  topBarSlot,
}: {
  children: ReactNode;
  pathname: string;
  items: readonly NavItem[];
  zoneLabel: string;
  topBarSlot: ReactNode;
}) {
  const navLabel = `${zoneLabel} navigation`;
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="sticky top-0 z-30 border-b border-border-subtle bg-nav-bg backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            {items.length > 0 ? (
              // Keyed by pathname: following a link remounts the drawer closed, so the new page is
              // not left hidden behind it on narrow screens.
              <Drawer
                key={pathname}
                side="left"
                title={navLabel}
                hideTitle
                trigger={
                  <Button variant="ghost" size="sm" aria-label="Open menu" className="lg:hidden">
                    <MenuIcon className="size-5" />
                  </Button>
                }
              >
                <SidebarNav items={items} pathname={pathname} label={navLabel} />
              </Drawer>
            ) : null}
            <Brand suffix={zoneLabel} />
          </div>
          {/* Wraps under the brand on narrow screens instead of widening the page. */}
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">{topBarSlot}</div>
        </div>
      </header>
      <div className="flex flex-1">
        {items.length > 0 ? (
          <aside className="hidden w-60 shrink-0 border-r border-border-subtle p-3 lg:block">
            <SidebarNav items={items} pathname={pathname} label={navLabel} />
          </aside>
        ) : null}
        <Main className="px-4 py-6 lg:px-8">
          <div className="mx-auto max-w-[1280px]">{children}</div>
        </Main>
      </div>
    </div>
  );
}

export function AdminShell({
  children,
  pathname,
  includePlanned,
  nav = ADMIN_NAV,
  campusName,
  account,
}: ShellBaseProps & { campusName: string; account?: ReactNode }) {
  return (
    <SidebarShell
      pathname={pathname}
      items={visibleNav(nav, { includePlanned })}
      zoneLabel="Campus admin"
      topBarSlot={
        <>
          <StatusChip tone="info" size="sm">
            <span className="sr-only">Campus: </span>
            {campusName}
          </StatusChip>
          {account}
        </>
      }
    >
      {children}
    </SidebarShell>
  );
}

export function HqShell({
  children,
  pathname,
  includePlanned,
  nav = HQ_NAV,
  campusSelector,
  account,
}: ShellBaseProps & { campusSelector?: ReactNode; account?: ReactNode }) {
  return (
    <SidebarShell
      pathname={pathname}
      items={visibleNav(nav, { includePlanned })}
      zoneLabel="HQ"
      topBarSlot={
        <>
          {campusSelector}
          {account}
        </>
      }
    >
      {children}
    </SidebarShell>
  );
}
