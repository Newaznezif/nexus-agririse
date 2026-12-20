"use client";

import { useAuth } from '@/hooks/useAuth';
import { useDemoMode } from '@/context/DemoModeContext';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useCallback, useRef } from 'react';
import { StatsCard } from '@/components/StatsCard';
import { UploadCard } from '@/components/UploadCard';
import { InsightTimeline, InsightTimelineHandle } from '@/components/InsightTimeline';
import { DatasetTable } from '@/components/DatasetTable';
import { DatasetPreview } from '@/components/DatasetPreview';
import { DemoToggle } from '@/components/DemoToggle';
import { DashboardAnalytics } from '@/components/DashboardAnalytics';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { getUserDatasets } from '@/services/database';
import { getUserInsights } from '@/services/insights';
import { demoDatasets } from '@/data/demoDatasets';
import { demoInsights } from '@/data/demoInsights';
import { Dataset } from '@/types';
import { Sparkles, Globe2, Database, BrainCircuit, Globe, CalendarDays } from 'lucide-react';
import Link from 'next/link';

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const { isDemoMode } = useDemoMode();
  const router = useRouter();

  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [storedInsightCount, setStoredInsightCount] = useState<number | null>(null);
  const [workspaceError, setWorkspaceError] = useState('');
  const [pipelineFreshness, setPipelineFreshness] = useState<string | null>(null);

  useEffect(() => {
    if (!user || isDemoMode || !isSupabaseConfigured()) return;
    async function fetchFreshness() {
      try {
        const { data } = await getSupabase()
          .from('harvester_status')
          .select('value')
          .eq('key', 'last_run')
          .single();
        if (data?.value?.last_updated) {
          const date = new Date(data.value.last_updated);
          setPipelineFreshness(date.toLocaleString());
        }
      } catch (err) {
        console.error("Error fetching pipeline freshness:", err);
      }
    }
    fetchFreshness();
  }, [user, isDemoMode]);

  const [previewData, setPreviewData] = useState<Record<string, unknown>[] | null>(null);
  const [previewColumns, setPreviewColumns] = useState<string[]>([]);
  const [previewFileName, setPreviewFileName] = useState<string>('');

  const insightTimelineRef = useRef<InsightTimelineHandle>(null);

  const fetchDatasets = useCallback(async () => {
    if (!user || isDemoMode) return;
    setWorkspaceError('');
    try {
      const [datasetResult, insightResult] = await Promise.all([
        getUserDatasets(user.id), getUserInsights(user.id),
      ]);
      setDatasets(datasetResult.success && datasetResult.data ? datasetResult.data : []);
      setStoredInsightCount(insightResult.data ? insightResult.data.length : null);
      setLoadedFor(user.id);
      if (!datasetResult.success || insightResult.error) {
        setWorkspaceError('Some account data could not be loaded. Please retry.');
      }
    } catch {
      setDatasets([]);
      setStoredInsightCount(null);
      setLoadedFor(user.id);
      setWorkspaceError('Account data could not be loaded. Please retry.');
    }
  }, [user, isDemoMode]);

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login');
    } else if (user) {
      let cancelled = false;
      queueMicrotask(() => { if (!cancelled) void fetchDatasets(); });
      return () => { cancelled = true; };
    }
  }, [user, loading, router, fetchDatasets]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse p-8">
        <div className="h-10 bg-gray-200 dark:bg-zinc-800 rounded w-1/3"></div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[0,1,2,3].map(i => <div key={i} className="h-28 bg-gray-200 dark:bg-zinc-800 rounded-xl" />)}
        </div>
        <div className="grid grid-cols-2 gap-6">
          <div className="h-72 bg-gray-200 dark:bg-zinc-800 rounded-xl" />
          <div className="h-72 bg-gray-200 dark:bg-zinc-800 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!user) return null;

  const accountLoaded = loadedFor === user.id;
  const activeDatasets = isDemoMode ? demoDatasets : accountLoaded ? datasets : [];
  const insightCount = isDemoMode ? demoInsights.length : accountLoaded ? storedInsightCount : null;
  const countries = [...new Set(activeDatasets.map(d => d.country).filter(country => country && !['global', 'unspecified'].includes(country.toLowerCase())))];

  const handlePreviewReady = (data: Record<string, unknown>[], columns: string[], fileName: string) => {
    setPreviewData(data);
    setPreviewColumns(columns);
    setPreviewFileName(fileName);
  };

  const handleUploadComplete = () => {
    fetchDatasets();
    insightTimelineRef.current?.refreshInsights();
  };

  return (
    <div className="space-y-8">
      {/* HERO WELCOME BANNER */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 sm:p-6">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Sparkles size={18} className="text-emerald-700 dark:text-emerald-400" />
              <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Workspace overview</span>
            </div>
            <h1 className="text-2xl font-bold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Agricultural intelligence overview
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-600 dark:text-zinc-400">
              Review your datasets and insights, or explore climate, market and geographic data.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-zinc-400">
              <span>{pipelineFreshness ? `Last stored sync: ${pipelineFreshness}` : 'No stored sync status available'}</span>
              <Link href="/dashboard/sources" className="font-semibold text-emerald-700 underline dark:text-emerald-400">View source status</Link>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <DemoToggle />
            <Link href="/dashboard/comparison"
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800">
              <Globe2 size={15} /> Cross-Border Intel
            </Link>
          </div>
        </div>
        {isDemoMode && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-4 py-2 text-sm text-violet-800 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200">
            <span className="w-2 h-2 rounded-full bg-violet-300 animate-pulse" />
            Demo Mode active — using pre-loaded African agribusiness intelligence data
          </div>
        )}
      </div>

      {!isDemoMode && workspaceError && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
          {workspaceError} <button type="button" className="ml-2 font-semibold underline" onClick={() => void fetchDatasets()}>Retry</button>
        </div>
      )}
      {/* STATS SECTION */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatsCard
          title="Datasets Uploaded"
          value={isDemoMode || (accountLoaded && !workspaceError) ? activeDatasets.length : '—'}
          subtitle="Ready for analysis"
          icon={Database}
          iconColor="text-blue-600 dark:text-blue-400"
          iconBg="bg-blue-50 dark:bg-blue-900/20"
        />
        <StatsCard
          title="AI Insights Generated"
          value={insightCount ?? '—'}
          subtitle="Stored analyses"
          icon={BrainCircuit}
          iconColor="text-emerald-600 dark:text-emerald-400"
          iconBg="bg-emerald-50 dark:bg-emerald-900/20"
        />
        <StatsCard
          title="Countries Covered"
          value={isDemoMode || (accountLoaded && !workspaceError) ? countries.length : '—'}
          subtitle="Regional footprint"
          icon={Globe}
          iconColor="text-purple-600 dark:text-purple-400"
          iconBg="bg-purple-50 dark:bg-purple-900/20"
        />
        <StatsCard
          title="Last Upload"
          value={activeDatasets.length > 0 && activeDatasets[0].created_at
            ? new Date(activeDatasets[0].created_at).toLocaleDateString()
            : '—'}
          subtitle="Most recent activity"
          icon={CalendarDays}
          iconColor="text-amber-600 dark:text-amber-400"
          iconBg="bg-amber-50 dark:bg-amber-900/20"
        />
      </section>

      {/* UPLOAD + INSIGHTS SPLIT */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {!isDemoMode ? (
          <UploadCard onPreviewReady={handlePreviewReady} onUploadComplete={handleUploadComplete} />
        ) : (
          <div className="bg-white dark:bg-zinc-900 rounded-xl border border-violet-100 dark:border-violet-800 shadow-sm p-6 flex flex-col items-center justify-center text-center min-h-[260px] gap-3">
            <div className="bg-violet-50 dark:bg-violet-900/20 p-4 rounded-full">
              <Sparkles size={24} className="text-violet-500" />
            </div>
            <h3 className="font-semibold text-gray-800 dark:text-white">Demo Mode Active</h3>
            <p className="text-sm text-gray-500">File uploads are disabled in demo mode. Turn off Demo Mode to upload real datasets.</p>
          </div>
        )}
        <div>
          <h2 className="text-xl font-bold mb-4">Latest Intelligence</h2>
          {isDemoMode ? (
            <div className="space-y-4">
              {demoInsights.slice(0, 2).map(ins => (
                <div key={ins.id} className="bg-white dark:bg-zinc-900 rounded-xl border border-gray-100 dark:border-zinc-800 shadow-sm p-5">
                  <div className="flex justify-between items-center mb-3">
                    <span className="text-xs font-semibold uppercase tracking-wider text-emerald-600">Market Intelligence</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                      ins.risk_level === 'Low' ? 'bg-emerald-100 text-emerald-700' :
                      ins.risk_level === 'Medium' ? 'bg-yellow-100 text-yellow-700' :
                      'bg-red-100 text-red-700'
                    }`}>{ins.risk_level} Risk</span>
                  </div>
                  <p className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed line-clamp-4">{ins.summary}</p>
                  <p className="text-xs text-gray-500 mt-2 italic">{ins.trend.slice(0, 100)}...</p>
                </div>
              ))}
            </div>
          ) : (
            <InsightTimeline ref={insightTimelineRef} datasets={datasets} />
          )}
        </div>
      </section>

      {/* CSV PREVIEW */}
      {previewData && !isDemoMode && (
        <section>
          <DatasetPreview data={previewData} columns={previewColumns} fileName={previewFileName} />
        </section>
      )}

      {/* ANALYTICS SECTION */}
      <section>
        <h2 className="text-xl font-bold mb-4">Agribusiness Analytics Overview</h2>
        <DashboardAnalytics />
      </section>

      {/* DATASETS TABLE */}
      <section>
        <DatasetTable datasets={activeDatasets} />
      </section>
    </div>
  );
}
