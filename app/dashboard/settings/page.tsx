"use client";

import { useState } from "react";
import Link from "next/link";
import { User, Bell, Shield, Database } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useDemoMode } from "@/context/DemoModeContext";

export default function SettingsPage() {
  const { user, loading } = useAuth();
  const { isDemoMode } = useDemoMode();
  const [notice, setNotice] = useState("");

  if (loading) return <p role="status">Loading account settings…</p>;
  if (!user) return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h1 className="text-2xl font-bold">Account settings</h1>
      <p className="my-3 text-sm">Sign in to view your account settings.</p>
      <Link className="text-emerald-700 underline dark:text-emerald-400" href="/login">Go to sign-in</Link>
    </section>
  );

  function clearLocalCache() {
    try {
      const hadCache = localStorage.getItem("cached_insights") !== null || localStorage.getItem("dashboard_state") !== null;
      localStorage.removeItem("cached_insights");
      localStorage.removeItem("dashboard_state");
      setNotice(hadCache ? "Local dashboard cache cleared. Your datasets were not changed." : "No saved dashboard cache was found.");
    } catch {
      setNotice("Local storage could not be cleared. Check your browser storage settings.");
    }
  }

  const settings = [
    { icon: User, title: "Profile", detail: isDemoMode ? "Demo account" : user.email || "Email unavailable", state: "Editing unavailable" },
    { icon: Bell, title: "Notifications", detail: "Email alert preferences are not available yet.", state: "Unavailable" },
    { icon: Shield, title: "Privacy and security", detail: "Two-factor authentication management is not available here.", state: "Unavailable" },
    { icon: Database, title: "Local cache", detail: "Clear saved dashboard state in this browser. This does not delete datasets.", state: "" },
  ];

  return (
    <div className="max-w-4xl space-y-6 pb-10">
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Account settings</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">Account information and available browser controls.</p>
      </header>
      <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
        {settings.map(({ icon: Icon, title, detail, state }) => (
          <section key={title} className="flex flex-wrap items-center gap-4 p-4 sm:p-6">
            <span className="rounded-lg bg-slate-100 p-3 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"><Icon size={20} aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">{title}</h2>
              <p className="mt-1 break-words text-sm text-slate-600 dark:text-zinc-400">{detail}</p>
            </div>
            {state ? <span className="text-sm text-slate-500 dark:text-zinc-400">{state}</span> :
              <button type="button" onClick={clearLocalCache} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-100 dark:border-zinc-700 dark:hover:bg-zinc-800">Clear cache</button>}
          </section>
        ))}
      </div>
      {notice && <p role="status" className="text-sm text-slate-600 dark:text-zinc-300">{notice}</p>}
    </div>
  );
}
