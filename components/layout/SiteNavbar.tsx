"use client";

import { usePathname } from "next/navigation";
import Navbar from "@/components/layout/Navbar";

/**
 * Global navigation for every route except the homepage.
 *
 * The homepage owns its navigation inside `HavenHome` because that navbar is
 * driven by hero visibility (`isScrolled={!isHeroVisible}`) and by the sticky
 * search overlay (`onExpand`). Rendering the global navbar there as well
 * produced two fixed headers (and two identical Google Fonts `@import` blocks).
 *
 * Admin routes render their own chrome in `AdminShell`; the marketing header
 * would sit on top of admin screens and eat a ~90px fixed strip of them.
 */
export default function SiteNavbar() {
  const pathname = usePathname();

  if (pathname === "/" || pathname.startsWith("/admin")) {
    return null;
  }

  return (
    <Navbar isScrolled={false} forceSearch searchLocation="" stayType="" />
  );
}
