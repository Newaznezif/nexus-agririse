"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  LayoutDashboard, Upload, BrainCircuit, BarChart3, Settings, Globe2, LogOut,
  CloudRain, CloudSun, TrendingUp, Map, History, ShieldAlert, Database, Menu, X
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useDemoMode } from "@/context/DemoModeContext";

const groups = [
  { label: "Workspace", items: [
    { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { label: "Upload dataset", href: "/dashboard/upload", icon: Upload },
    { label: "AI insights", href: "/dashboard/insights", icon: BrainCircuit },
    { label: "Analytics", href: "/dashboard/analytics", icon: BarChart3 },
    { label: "Cross-border intel", href: "/dashboard/comparison", icon: Globe2 },
  ] },
  { label: "Intelligence", items: [
    { label: "Climate monitor", href: "/dashboard/climate", icon: CloudRain },
    { label: "Weather forecasts", href: "/dashboard/forecasts", icon: CloudSun },
    { label: "Market intelligence", href: "/dashboard/market", icon: TrendingUp },
    { label: "Geospatial layers", href: "/dashboard/map", icon: Map },
    { label: "Data sources", href: "/dashboard/sources", icon: Database },
  ] },
  { label: "System", items: [
    { label: "Audit history", href: "/dashboard/audit", icon: History, planned: true },
    { label: "Security alerts", href: "/dashboard/security", icon: ShieldAlert, planned: true },
    { label: "Settings", href: "/dashboard/settings", icon: Settings },
  ] },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { isDemoMode, toggleDemoMode } = useDemoMode();
  const [open, setOpen] = useState(false);
  const [width, setWidth] = useState(248);
  const [accountError, setAccountError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  useEffect(() => {
    const closeOnHistory = () => setOpen(false);
    window.addEventListener("popstate", closeOnHistory);
    return () => window.removeEventListener("popstate", closeOnHistory);
  }, []);

  const navigation = (
    <nav aria-label="Workspace navigation" className="flex-1 space-y-5 overflow-y-auto p-3">
      {groups.map(group => (
        <div key={group.label}>
          <p className="px-3 pb-2 text-xs font-semibold tracking-wide text-slate-500 dark:text-zinc-400">{group.label}</p>
          <div className="space-y-0.5">
            {group.items.map(item => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}
                  onClick={() => setOpen(false)} className={active ? "workspace-link is-current" : "workspace-link"}>
                  <Icon size={19} aria-hidden="true" className="shrink-0" />
                  <span className="min-w-0 flex-1">{item.label}</span>
                  {"planned" in item && <span className="text-[10px] font-medium text-slate-500 dark:text-zinc-400">Planned</span>}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const account = (
    <div className="border-t border-slate-200 p-4 dark:border-zinc-800">
      {user && <p className="mb-2 truncate text-sm font-medium text-slate-700 dark:text-zinc-300">{isDemoMode ? "Demo workspace" : user.email}</p>}
      <button type="button" onClick={async () => {
        setOpen(false);
        if (isDemoMode) toggleDemoMode();
        else {
          try { await logout(); }
          catch { setAccountError("Sign-out failed. Please try again."); return; }
        }
        setAccountError("");
        router.push("/login");
      }} className="workspace-link w-full text-left">
        <LogOut size={18} aria-hidden="true" /> {isDemoMode ? "Exit demo" : "Sign out"}
      </button>
      {accountError && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{accountError}</p>}
    </div>
  );

  return (
    <>
      <div className="sticky top-16 z-30 flex w-full items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 dark:border-zinc-800 dark:bg-zinc-950 lg:hidden">
        <button ref={trigger} type="button" className="icon-control" aria-label="Open workspace navigation"
          aria-expanded={open} aria-controls="workspace-dialog" onClick={() => setOpen(true)}><Menu size={21} /></button>
        <span className="text-sm font-semibold text-slate-700 dark:text-zinc-200">Workspace navigation</span>
      </div>
      <aside style={{ width }} className="sticky top-16 hidden h-[calc(100dvh-4rem)] shrink-0 flex-col border-r border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-950 lg:flex">
        {navigation}
        {account}
        <div role="separator" aria-label="Resize workspace navigation" aria-orientation="vertical"
          aria-valuemin={220} aria-valuemax={360} aria-valuenow={width} tabIndex={0}
          className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none hover:bg-emerald-500/30 focus-visible:bg-emerald-500/40"
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              setWidth(Math.max(220, Math.min(360, e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left)));
            }
          }}
          onKeyDown={e => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              setWidth(w => Math.max(220, Math.min(360, w + (e.key === "ArrowRight" ? 16 : -16))));
            }
          }} />
      </aside>
      <dialog ref={dialog} id="workspace-dialog" aria-label="Workspace navigation"
        onClose={() => { setOpen(false); trigger.current?.focus(); }}
        onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}
        className="workspace-dialog bg-white text-slate-900 dark:bg-zinc-950 dark:text-zinc-100">
        <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-zinc-800">
          <span className="font-semibold">Workspace</span>
          <button type="button" aria-label="Close workspace navigation" className="icon-control" onClick={() => setOpen(false)}><X size={20} /></button>
        </div>
        {navigation}
        {account}
      </dialog>
    </>
  );
}
