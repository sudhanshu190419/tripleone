"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AdminGuard from "@/app/admin/AdminGuard";
import { signOutAdmin } from "@/lib/services/auth";

type MenuItem = {
  name: string;
  path: string;
};

type MenuGroup = {
  label: string;
  items: MenuItem[];
};

const menuGroups: MenuGroup[] = [
  {
    label: "Overview",
    items: [
      {
        name: "Dashboard",
        path: "/admin/dashboard",
      },
    ],
  },
  {
    label: "Properties",
    items: [
      {
        name: "All Properties",
        path: "/admin/properties",
      },
      {
        name: "Add Property",
        path: "/admin/add-property",
      },
      {
        name: "Availability",
        path: "/admin/availability",
      },
    ],
  },
  {
    label: "Settings",
    items: [
      {
        name: "Locations",
        path: "/admin/settings/locations",
      },
      {
        name: "Property Types",
        path: "/admin/settings/categories",
      },
      {
        name: "Stay Categories",
        path: "/admin/settings/stay-categories",
      },
      {
        name: "Carousel Images",
        path: "/admin/settings/carousel",
      },
    ],
  },
];

const allItems = menuGroups.flatMap((group) => group.items);

/** Longest matching prefix wins, so /admin/properties/12 highlights "All Properties". */
function isActivePath(pathname: string, path: string) {
  const match = allItems
    .filter(
      (item) => pathname === item.path || pathname.startsWith(`${item.path}/`)
    )
    .sort((a, b) => b.path.length - a.path.length)[0];

  return match?.path === path;
}

export default function AdminShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [loggingOut, setLoggingOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the mobile menu on navigation.
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  // Escape closes the menu and the page behind it does not scroll.
  useEffect(() => {
    if (!menuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await signOutAdmin();
    } finally {
      window.location.replace("/login");
    }
  };

  const navList = (
    <nav aria-label="Admin sections" className="space-y-6">
      {menuGroups.map((group) => (
        <div key={group.label}>
          <p className="px-2 text-[11px] font-semibold uppercase tracking-[0.09em] text-neutral-400">
            {group.label}
          </p>
          <ul className="mt-1.5 space-y-0.5">
            {group.items.map((item) => {
              const active = isActivePath(pathname, item.path);

              return (
                <li key={item.path}>
                  <Link
                    href={item.path}
                    aria-current={active ? "page" : undefined}
                    className={`block rounded-md px-2 py-1.5 text-sm leading-5 transition-colors ${
                      active
                        ? "bg-neutral-900 font-semibold text-white"
                        : "text-neutral-700 hover:bg-neutral-100"
                    }`}
                  >
                    {item.name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <AdminGuard>
      <div className="min-h-screen bg-white text-neutral-900">
        {/* Mobile bar */}
        <header className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-neutral-200 bg-white px-4 py-3 md:hidden">
          <Link href="/admin/dashboard" className="text-sm font-semibold">
            Haven Admin
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-700 disabled:opacity-60"
            >
              {loggingOut ? "Signing out…" : "Log out"}
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-controls="admin-mobile-menu"
              className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-700"
            >
              {menuOpen ? "Close" : "Menu"}
            </button>
          </div>
        </header>

        {menuOpen && (
          <div
            id="admin-mobile-menu"
            className="sticky top-[57px] z-30 max-h-[70vh] overflow-y-auto border-b border-neutral-200 bg-white px-4 py-4 md:hidden"
          >
            {navList}
          </div>
        )}

        <div className="mx-auto flex w-full max-w-[1400px]">
          {/* Desktop sidebar */}
          <aside className="sticky top-0 hidden h-screen w-[236px] shrink-0 flex-col overflow-y-auto border-r border-neutral-200 bg-neutral-50 px-3 py-5 md:flex">
            <div className="px-2">
              <Link href="/admin/dashboard" className="text-sm font-semibold">
                Haven Admin
              </Link>
              <p className="mt-0.5 text-xs text-neutral-500">Content management</p>
            </div>

            <div className="mt-6 flex-1">{navList}</div>

            <div className="mt-6 space-y-1 border-t border-neutral-200 pt-3">
              <Link
                href="/"
                target="_blank"
                rel="noreferrer"
                className="block rounded-md px-2 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100"
              >
                View public site ↗
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                className="block w-full rounded-md px-2 py-1.5 text-left text-sm text-neutral-600 hover:bg-neutral-100 disabled:opacity-60"
              >
                {loggingOut ? "Signing out…" : "Log out"}
              </button>
            </div>
          </aside>

          <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 md:px-8 md:py-8">
            {children}
          </main>
        </div>
      </div>
    </AdminGuard>
  );
}
