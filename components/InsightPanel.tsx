import type { Insight } from '@/types';

export function InsightPanel({ insight }: { insight?: Insight | null }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h3 className="mb-3 font-semibold">Stored analysis</h3>
      {insight ? (
        <div className="space-y-2 text-sm">
          <p>{insight.summary}</p>
          <p>Reported risk: {insight.risk_level}</p>
          <p>Reported trend: {insight.trend}</p>
        </div>
      ) : <p className="text-sm text-slate-600 dark:text-zinc-400">No stored analysis is available.</p>}
    </section>
  );
}
