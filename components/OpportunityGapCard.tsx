"use client";
import type { OpportunityGap } from '@/services/comparison';
import { GitCompare } from 'lucide-react';

interface OpportunityGapCardProps {
  opportunity: OpportunityGap;
}

export const OpportunityGapCard = ({ opportunity }: OpportunityGapCardProps) => (
  <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-3 dark:border-zinc-700 dark:bg-zinc-900">
    <div className="flex flex-wrap justify-between items-start gap-2">
      <h4 className="font-semibold text-gray-900 dark:text-white text-sm flex items-center gap-2">
        <GitCompare size={15} className="text-slate-500 shrink-0" />
        {opportunity.title}
      </h4>
      <span className="text-xs font-medium px-2 py-1 rounded-full bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
        Trade potential unassessed
      </span>
    </div>
    <p className="text-xs text-gray-500 dark:text-gray-400">Countries: {opportunity.countries}</p>
    <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed">{opportunity.suggestedAction}</p>
  </div>
);
