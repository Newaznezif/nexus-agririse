"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Menu, Moon, Sun, X } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { LanguageSwitcher } from "./LanguageSwitcher";

const publicLinks = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/services", label: "Services" },
  { href: "/#insights", label: "Insights" },
  { href: "/testimonial", label: "Spotlight" },
  { href: "/pricing", label: "Pricing" },
  { href: "/contact", label: "Contact" },
];

function subscribeTheme(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("themechange", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("themechange", callback);
  };
}

function readTheme(): "light" | "dark" {
  return localStorage.getItem("theme") === "dark" ? "dark" : "light";
}

export function Navbar() {
  const pathname = usePathname();
  const workspace = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  const { user, loading } = useAuth();
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "light" as const);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  function toggleTheme() {
    const next = theme === "light" ? "dark" : "light";
    localStorage.setItem("theme", next);
    window.dispatchEvent(new Event("themechange"));
  }

  return (
    <header className="app-header sticky top-0 z-40 border-b border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <nav aria-label={workspace ? "Workspace header" : "Site navigation"} className="mx-auto flex h-16 max-w-[1920px] items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" onClick={() => setMenuOpen(false)} className="flex shrink-0 items-center gap-2.5 font-bold tracking-tight text-emerald-800 dark:text-emerald-400">
          <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-white sm:h-10 sm:w-10">
            {/* The logo is a local SVG asset. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/Logo.svg" alt="" className="h-full w-full object-contain" />
          </span>
          <span className="whitespace-nowrap text-base sm:text-xl">Nexus AgriRise</span>
        </Link>
        {workspace ? (
          <span className="mr-auto hidden border-l border-slate-200 pl-4 text-sm font-medium text-slate-500 dark:border-zinc-700 dark:text-zinc-400 sm:inline">Workspace</span>
        ) : (
          <div className="hidden items-center gap-4 xl:flex">
            {publicLinks.map(link => (
              <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined}
                className={pathname === link.href ? "nav-link is-current" : "nav-link"}>{link.label}</Link>
            ))}
          </div>
        )}
        <div className="flex items-center gap-1 sm:gap-2">
          <LanguageSwitcher />
          <button type="button" onClick={toggleTheme} aria-label={theme === "light" ? "Use dark theme" : "Use light theme"}
            className="icon-control">{theme === "light" ? <Moon size={19} /> : <Sun size={19} />}</button>
          {!workspace && !loading && (
            <Link href={user ? "/dashboard" : "/login"} className="hidden rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 sm:inline-flex">
              {user ? "Workspace" : "Sign in"}
            </Link>
          )}
          {!workspace && (
            <button type="button" className="icon-control xl:hidden" aria-label={menuOpen ? "Close site menu" : "Open site menu"}
              aria-expanded={menuOpen} aria-controls="site-menu" onClick={() => setMenuOpen(!menuOpen)}>
              {menuOpen ? <X size={21} /> : <Menu size={21} />}
            </button>
          )}
        </div>
      </nav>
      {!workspace && menuOpen && (
        <nav id="site-menu" aria-label="Site menu" className="grid gap-1 border-t border-slate-200 p-3 dark:border-zinc-800 xl:hidden">
          {publicLinks.map(link => <Link key={link.href} href={link.href} onClick={() => setMenuOpen(false)} className="nav-link">{link.label}</Link>)}
          <Link href={user ? "/dashboard" : "/login"} onClick={() => setMenuOpen(false)} className="nav-link">{user ? "Workspace" : "Sign in"}</Link>
        </nav>
      )}
    </header>
  );
}
