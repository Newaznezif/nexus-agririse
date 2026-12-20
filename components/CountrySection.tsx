"use client";

import type { Dataset, Insight } from "@/types";
import { ExportButton } from "./ExportButton";

interface CountrySectionProps {
  insight: Insight;
  dataset: Dataset;
}

/** Display the stored analysis without inventing measurements or signatures. */
export function CountrySection({ insight, dataset }: CountrySectionProps) {
  return (
    <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Stored analysis</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">{dataset.name} · {dataset.country || "Global"}</p>
        </div>
        <ExportButton dataset={dataset} insight={insight} />
      </header>
      <dl className="grid gap-4 sm:grid-cols-2">
        <div><dt className="text-sm text-slate-600 dark:text-zinc-400">Reported trend</dt><dd className="font-medium">{insight.trend}</dd></div>
        <div><dt className="text-sm text-slate-600 dark:text-zinc-400">Reported risk level</dt><dd className="font-medium">{insight.risk_level}</dd></div>
      </dl>
      <div>
        <h3 className="font-semibold">Analysis summary</h3>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{insight.summary}</p>
      </div>
      <p className="text-sm text-slate-600 dark:text-zinc-400">This stored analysis has no publisher evidence attached. Use the evidence report for sourced observations.</p>
    </section>
  );
}
