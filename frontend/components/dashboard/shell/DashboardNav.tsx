"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Link2, Settings, Users } from "lucide-react";

/** Design doc tabs — Calendar / Clients / Book Link / Settings. */
const NAV_ITEMS = [
  { href: "/dashboard", label: "Calendar", icon: CalendarDays, exact: true },
  { href: "/dashboard/clients", label: "Clients", icon: Users },
  { href: "/dashboard/book-link", label: "Book Link", icon: Link2 },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
] as const;

function isActive(pathname: string, href: string, exact?: boolean) {
  if (exact) {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

type DashboardNavProps = {
  initials: string;
  studioName?: string;
  planLabel: string;
};

export function DashboardNav({
  initials,
  studioName = "Luna Hair Studio",
  planLabel,
}: DashboardNavProps) {
  const pathname = usePathname();

  return (
    <nav className="sp-nav" aria-label="Main">
      <div className="sp-nav-brand" aria-hidden>
        <div className="sp-nav-mark">SP</div>
        <span className="sp-nav-brand-name">SalonPilot</span>
      </div>

      <ul className="sp-nav-list">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isActive(
            pathname,
            item.href,
            "exact" in item ? item.exact : false,
          );
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={active ? "sp-nav-link is-active" : "sp-nav-link"}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={22} strokeWidth={1.75} aria-hidden />
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="sp-nav-footer">
        <div className="sp-nav-studio">
          <div className="sp-nav-avatar" aria-hidden>
            {initials}
          </div>
          <div className="sp-nav-studio-copy">
            <strong>{studioName}</strong>
            <span>{planLabel}</span>
          </div>
        </div>
      </div>
    </nav>
  );
}
