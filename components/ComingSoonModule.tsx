"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";

interface ComingSoonProps {
  title: string;
  icon: LucideIcon;
  description: string;
}

export function ComingSoonModule({ title, icon: Icon, description }: ComingSoonProps) {
  return (
    <section className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900 sm:p-8">
      <div className="mb-5 inline-flex rounded-xl bg-slate-100 p-3 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
        <Icon size={24} aria-hidden="true" />
      </div>
      <p className="mb-2 text-sm font-semibold text-amber-700 dark:text-amber-400">Planned module</p>
      <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
      <p className="mt-3 leading-relaxed text-slate-600 dark:text-zinc-300">This module is not available yet.</p>
      <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-zinc-400">Planned scope: {description}</p>
      <Link href="/dashboard" className="mt-6 inline-flex rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800">
        Return to overview
      </Link>
    </section>
  );
}
