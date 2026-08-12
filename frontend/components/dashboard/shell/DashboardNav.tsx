"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarCheck,
  CalendarDays,
  Menu,
  Users,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Today", icon: CalendarCheck, exact: true },
  { href: "/dashboard/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/dashboard/clients", label: "Clients", icon: Users },
  { href: "/dashboard/settings", label: "More", icon: Menu },
] as const;

function isActive(pathname: string, href: string, exact?: boolean) {
  if (exact) {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

type DashboardNavProps = {
  initials: string;
  avatarUrl?: string | null;
  studioName?: string;
  planLabel: string;
};

export function DashboardNav({
  initials,
  avatarUrl,
  studioName = "Luna Hair Studio",
  planLabel,
}: DashboardNavProps) {
  const pathname = usePathname();

  return (
    <nav className="sp-nav" aria-label="Main">
      <div className="sp-nav-brand" aria-hidden>
        <div className="sp-nav-mark">
          <Image
            src="/brand/icon-192.png"
            alt=""
            width={32}
            height={32}
            className="sp-nav-mark-img"
            priority
          />
        </div>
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
                <Icon size={20} strokeWidth={active ? 2.1 : 1.75} aria-hidden />
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="sp-nav-footer">
        <Link href="/dashboard/settings" className="sp-nav-studio">
          <div className="sp-nav-avatar" aria-hidden>
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatarUrl} alt="" />
            ) : (
              initials
            )}
          </div>
          <div className="sp-nav-studio-copy">
            <strong>{studioName}</strong>
            <span>{planLabel}</span>
          </div>
        </Link>
      </div>
    </nav>
  );
}
