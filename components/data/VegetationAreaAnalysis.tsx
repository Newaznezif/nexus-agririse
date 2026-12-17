'use client';

import { useMemo, useState, type FormEvent } from 'react';

import { ProvenanceLabel, type ProvenanceView } from '@/components/data/ProvenanceLabel';
import { Loading, Metric, Panel, dayLabel, fmt } from '@/components/data/ui';
import { ETHIOPIA_ADM1_NAMES } from '@/lib/data/vegetationAreas';
import { createVegetationAreaCsv } from '@/lib/data/vegetationCsv';

type Position = [number, number];

interface AreaAggregate {
  date: string;
  status: string;
  meanNdvi: number | null;
  medianNdvi: number | null;
  intersectingPixelCount: number;
  validPixelCount: number;
  validAreaM2: number;
  boundaryAreaM2: number;
  gridCoveragePercent: number;
  validCoveragePercent: number;
}

interface HistoryItem {
  date: string;
  status: string;
  aggregate: AreaAggregate | null;
  error: { code: string; message: string } | null;
}

interface AreaResult {
  product: string;
  area: {
    label: string;
    scope: 'admin1' | 'project';
    boundaryId: string | null;
    areaKm2: number;
    boundarySource: string;
    boundaryRevision: string | null;
    boundaryLicense: string;
  };
  spatialResolution: { nominalMeters: number; effectiveMeters: number };
  temporalResolutionDays: number;
  latestAvailableDate: string;
  observedDate: string;
  current: AreaAggregate | null;
  currentStatus: string;
  history: HistoryItem[];
  monthlyAggregates: {
    month: string;
    meanNdvi: number | null;
    acceptedComposites: number;
    rejectedComposites: number;
  }[];
  baseline: {
    period: string;
    minimumSamples: number;
    status: string;
    targetDate: string | null;
    anomaly: number | null;
    vci: number | null;
    sampleCount: number;
    candidateCount: number;
    missingYears: number[];
    failedYears: number[];
    observations: {
      year: number;
      date: string;
      status: string;
      meanNdvi: number | null;
      validPixelCount: number;
      validCoveragePercent: number;
    }[];
    reason: string;
  };
  coverage: {
    intersectingPixelCount: number;
    validPixelCount: number;
    gridAreaPercent: number;
    validAreaPercent: number;
    minimumGridAreaPercent: number;
    minimumValidAreaPercent: number;
    minimumValidPixelCount: number;
  };
  map: {
    date: string;
    cells: {
      intersections: Position[][][];
      ndvi: number | null;
      quality: string;
      intersectionAreaFraction: number;
    }[];
    sampled: boolean;
    valueScope: 'pixel-observation';
  };
  freshness: {
    retrievedAt: string;
    daysSinceObservation: number;
    staleAfterDays: number;
    stale: boolean;
  };
  limitations: string[];
}

interface Envelope {
  ok: boolean;
  data?: AreaResult;
  provenance?: ProvenanceView | null;
  error?: { code: string; message: string };
}

interface PersistedEnvelope {
  ok: boolean;
  data?: {
    state: 'available' | 'stale' | 'no_data' | 'unavailable' | 'invalid';
    reason?: string;
    checkedAt?: string;
    area?: { name: string };
    product?: string;
    latestAvailableCompositeDate?: string | null;
    observation?: {
      observedOn: string;
      status: string;
      meanNdvi: number | null;
      medianNdvi: number | null;
      validPixelCount: number;
      intersectingPixelCount: number;
      gridCoveragePercent: number;
      validCoveragePercent: number;
      effectiveResolutionMeters: number;
      sourceName: string;
      sourceUrl: string;
      sourceLicense: string;
      methodology: string;
      retrievedAt: string;
    } | null;
    baseline?: {
      targetDate: string;
      status: string;
      anomaly: number | null;
      vci: number | null;
      sampleCount: number;
      candidateCount: number;
      method: string;
    } | null;
    freshness?: { daysSinceObservation: number; staleAfterDays: number; stale: boolean } | null;
    operations?: {
      lastAttempt: { status: string; startedAt: string | null; finishedAt: string | null } | null;
      lastSuccessfulAt: string | null;
      lastFailedAt: string | null;
      lastError: string | null;
      observationsRetrieved: number | null;
      validObservationCount: number | null;
      validAreaCoveragePercent: number | null;
      providerResponse: { attempts: number; meanMs: number; maxMs: number } | null;
      failedAreas: string[];
      unsupportedAreas: string[];
    };
    operationsAvailable?: boolean;
  };
}

function mapColor(value: number | null): string {
  if (value === null) return '#9ca3af';
  if (value < 0.1) return '#b45309';
  if (value < 0.25) return '#eab308';
  if (value < 0.45) return '#84cc16';
  return '#15803d';
}

function downloadAreaReport(result: AreaResult, provenance: ProvenanceView | null): void {
  const csv = createVegetationAreaCsv(result, provenance);
  const blobUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = `vegetation-${result.area.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${result.observedDate}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1_000);
}

function VegetationPixelMap({ cells, sampled }: { cells: AreaResult['map']['cells']; sampled: boolean }) {
  const shape = useMemo(() => {
    const points = cells.flatMap((cell) => cell.intersections.flatMap((polygon) => polygon.flat()));
    if (points.length === 0) return null;
    const centerLatitude = points.reduce((sum, point) => sum + point[1], 0) / points.length;
    const xScale = Math.cos((centerLatitude * Math.PI) / 180);
    const projected = points.map(([longitude, latitude]) => [longitude * xScale, -latitude] as const);
    const minX = Math.min(...projected.map((point) => point[0]));
    const maxX = Math.max(...projected.map((point) => point[0]));
    const minY = Math.min(...projected.map((point) => point[1]));
    const maxY = Math.max(...projected.map((point) => point[1]));
    const width = 720;
    const height = 340;
    const margin = 12;
    const scale = Math.min((width - margin * 2) / Math.max(maxX - minX, 0.0001), (height - margin * 2) / Math.max(maxY - minY, 0.0001));
    const x = (longitude: number) => margin + (longitude * xScale - minX) * scale + (width - margin * 2 - (maxX - minX) * scale) / 2;
    const y = (latitude: number) => margin + (-latitude - minY) * scale + (height - margin * 2 - (maxY - minY) * scale) / 2;
    return {
      width,
      height,
      cells: cells.map((cell) => ({
        ...cell,
        path: cell.intersections.flatMap((polygon) => polygon.map((ring) => {
          if (ring.length === 0) return '';
          return `${ring.map(([longitude, latitude], index) => `${index === 0 ? 'M' : 'L'}${x(longitude).toFixed(2)},${y(latitude).toFixed(2)}`).join(' ')} Z`;
        })).join(' '),
      })),
    };
  }, [cells]);

  if (!shape) return <p className="text-sm text-gray-500">No pixel footprints intersect this boundary.</p>;
  return (
    <div>
      <svg viewBox={`0 0 ${shape.width} ${shape.height}`} role="img" aria-label="Quality-screened MODIS NDVI pixels clipped to the selected area" className="w-full rounded-xl bg-slate-50 dark:bg-zinc-950">
        {shape.cells.map((cell, index) => (
          <path
            key={`${index}-${cell.quality}`}
            d={cell.path}
            fill={mapColor(cell.ndvi)}
            fillRule="evenodd"
            stroke="#ffffff"
            strokeWidth="0.35"
            opacity={cell.ndvi === null ? 0.45 : 0.9}
          >
            <title>{cell.ndvi === null ? `Excluded: ${cell.quality}` : `NDVI ${cell.ndvi.toFixed(3)} · ${cell.quality}`}</title>
          </path>
        ))}
      </svg>
      <p className="mt-2 text-[11px] text-gray-500">
        Pixel footprints are clipped to the submitted boundary. {sampled ? 'Map cells are sampled for display; calculations use every intersecting pixel.' : 'Every intersecting pixel is displayed.'}
      </p>
    </div>
  );
}

function TrendChart({ rows, title }: { rows: { label: string; value: number | null }[]; title: string }) {
  const usable = rows.filter((row) => row.value !== null);
  if (usable.length < 2) return <p className="text-sm text-gray-500">At least two valid observations are needed for a trend line.</p>;
  const width = 720;
  const height = 220;
  const padding = 24;
  const values = usable.map((row) => row.value as number);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(max - min, 0.02);
  const points = usable.map((row, index) => ({
    x: padding + (index * (width - padding * 2)) / Math.max(usable.length - 1, 1),
    y: height - padding - (((row.value as number) - min) / range) * (height - padding * 2),
    ...row,
  }));
  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title} className="w-full rounded-xl bg-gray-50 dark:bg-zinc-950">
        <polyline points={points.map((point) => `${point.x},${point.y}`).join(' ')} fill="none" stroke="#059669" strokeWidth="3" />
        {points.map((point) => <circle key={point.label} cx={point.x} cy={point.y} r="4" fill="#047857"><title>{point.label}: {point.value?.toFixed(3)}</title></circle>)}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-gray-500">
        {points.filter((_, index) => index === 0 || index === points.length - 1 || index % Math.ceil(points.length / 5) === 0).map((point) => (
          <span key={point.label}>{point.label}: {point.value?.toFixed(3)}</span>
        ))}
      </div>
    </div>
  );
}

export function VegetationAreaAnalysis() {
  const [scope, setScope] = useState<'admin1' | 'project'>('admin1');
  const [region, setRegion] = useState<string>(ETHIOPIA_ADM1_NAMES[0]);
  const [projectName, setProjectName] = useState('');
  const [geoJson, setGeoJson] = useState('');
  const [includeBaseline, setIncludeBaseline] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AreaResult | null>(null);
  const [provenance, setProvenance] = useState<ProvenanceView | null>(null);
  const [comparisons, setComparisons] = useState<AreaResult[]>([]);
  const [persisted, setPersisted] = useState<PersistedEnvelope['data'] | null>(null);
  const [persistedLoad, setPersistedLoad] = useState<'idle' | 'loading' | 'ready' | 'unavailable' | 'not-applicable'>('idle');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setPersisted(null);
    setPersistedLoad(scope === 'admin1' ? 'loading' : 'not-applicable');
    try {
      const query = includeBaseline ? '?baseline=1' : '';
      let liveRequest: Promise<Response>;
      if (scope === 'admin1') {
        liveRequest = fetch(`/api/data/vegetation/area?region=${encodeURIComponent(region)}${includeBaseline ? '&baseline=1' : ''}`);
      } else {
        let geometry: unknown;
        try {
          geometry = JSON.parse(geoJson) as unknown;
        } catch {
          throw new Error('Paste a valid GeoJSON Polygon, MultiPolygon, or polygon Feature.');
        }
        liveRequest = fetch(`/api/data/vegetation/area${query}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: projectName, geometry }),
        });
      }

      const persistedRequest = scope === 'admin1'
        ? fetch(`/api/data/vegetation/persisted?region=${encodeURIComponent(region)}`)
          .then(async (response) => response.ok ? await response.json() as PersistedEnvelope : null)
          .catch(() => null)
        : Promise.resolve(null);
      const [liveOutcome, persistedPayload] = await Promise.all([
        liveRequest.then((response) => ({ ok: true as const, response })).catch((caught: unknown) => ({ ok: false as const, error: caught })),
        persistedRequest,
      ]);
      if (scope === 'admin1') {
        if (persistedPayload?.data) {
          setPersisted(persistedPayload.data);
          setPersistedLoad('ready');
        } else {
          setPersistedLoad('unavailable');
        }
      }
      if (!liveOutcome.ok) throw liveOutcome.error;
      const response = liveOutcome.response;
      const payload = await response.json() as Envelope;
      if (!response.ok || !payload.ok || !payload.data) {
        throw new Error(payload.error?.message ?? `Area analysis failed (${response.status}).`);
      }
      setResult(payload.data);
      setProvenance(payload.provenance ?? null);
      setComparisons((previous) => [
        payload.data as AreaResult,
        ...previous.filter((item) => item.area.label !== payload.data?.area.label),
      ].slice(0, 8));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Area analysis could not be completed.');
    } finally {
      setLoading(false);
    }
  }

  const trendRows = useMemo(() => result?.history.map((item) => ({
    label: dayLabel(item.date),
    value: item.aggregate?.status === 'available' ? item.aggregate.meanNdvi : null,
  })) ?? [], [result]);
  const baselineRows = useMemo(() => result?.baseline.observations.map((item) => ({
    label: String(item.year),
    value: item.status === 'available' ? item.meanNdvi : null,
  })) ?? [], [result]);

  return (
    <div className="space-y-4 md:space-y-6">
      <Panel
        title="Geographic vegetation intelligence"
        hint="Boundary-based MOD13Q1 observations. Only actual 16-day satellite pixels intersecting the selected geometry contribute to statistics."
      >
        <form onSubmit={submit} className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Boundary type">
              <button type="button" onClick={() => { setScope('admin1'); setPersisted(null); setPersistedLoad('idle'); }} className={`rounded-lg px-3 py-2 text-xs font-bold ${scope === 'admin1' ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-gray-300'}`}>Pinned ADM1 boundary</button>
              <button type="button" onClick={() => { setScope('project'); setPersisted(null); setPersistedLoad('not-applicable'); }} className={`rounded-lg px-3 py-2 text-xs font-bold ${scope === 'project' ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-gray-300'}`}>Project GeoJSON</button>
            </div>
            {scope === 'admin1' ? (
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300">
                Region
                <select value={region} onChange={(event) => { setRegion(event.target.value); setPersisted(null); setPersistedLoad('idle'); }} className="mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950">
                  {ETHIOPIA_ADM1_NAMES.map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
            ) : (
              <div className="grid gap-3">
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300">
                  Project area name
                  <input value={projectName} onChange={(event) => setProjectName(event.target.value)} required maxLength={120} className="mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-950" />
                </label>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300">
                  Polygon or Feature GeoJSON
                  <textarea value={geoJson} onChange={(event) => setGeoJson(event.target.value)} required rows={5} className="mt-1 block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-950" placeholder='{"type":"Polygon","coordinates":[...]}' />
                </label>
              </div>
            )}
            <label className="flex items-start gap-2 text-xs text-gray-600 dark:text-gray-300">
              <input type="checkbox" checked={includeBaseline} onChange={(event) => setIncludeBaseline(event.target.checked)} className="mt-0.5 accent-emerald-700" />
              Load same-season 2001–2020 area baseline (up to 20 additional provider requests)
            </label>
          </div>
          <button type="submit" disabled={loading} className="self-end rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60">
            {loading ? 'Analyzing…' : 'Analyze area'}
          </button>
        </form>
        <p className="mt-3 text-[11px] text-gray-500">
        Current regional boundaries are not uniform in vintage: this analysis uses geoBoundaries ADM1 vintage 2016, including legacy SNNPR. Project polygons must fall inside that pinned Ethiopia outline. Woreda and kebele boundaries are not enabled because an appropriately licensed analytical source has not been established.
        </p>
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
      </Panel>

      {scope === 'admin1' && persistedLoad !== 'idle' && (
        <Panel
          title={persisted?.area?.name ? `${persisted.area.name} · persisted MODIS snapshot` : 'Persisted MODIS snapshot'}
          hint="Database summary from a prior synchronization; this read does not contact the satellite provider."
          right={persisted?.state === 'stale'
            ? <span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-bold text-amber-800">Stale snapshot</span>
            : persisted?.state === 'available'
              ? <span className="rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800">Stored snapshot</span>
              : undefined}
        >
          {persistedLoad === 'loading' && <p className="text-sm text-gray-500">Checking persisted summaries; live analysis remains available.</p>}
          {persistedLoad === 'unavailable' && <p className="text-sm text-amber-700 dark:text-amber-300">The stored summary could not be read. The live analysis request continues independently.</p>}
          {persistedLoad === 'ready' && persisted && (
            <>
              {(persisted.state === 'no_data' || persisted.state === 'unavailable' || persisted.state === 'invalid') && (
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  {persisted.reason ?? 'No valid stored snapshot is available.'} Live MODIS analysis remains separate and can still be displayed below.
                </p>
              )}
              {persisted.observation && (
                <>
                  <p className="mb-3 text-xs text-gray-600 dark:text-gray-300">
                    Observed {dayLabel(persisted.observation.observedOn)} · retrieved {new Date(persisted.observation.retrievedAt).toLocaleString()} · {persisted.freshness?.daysSinceObservation ?? '—'} days since observation · {persisted.observation.effectiveResolutionMeters.toFixed(1)} m effective resolution
                    {persisted.state === 'stale' ? ' · historical; not presented as current' : ''}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <Metric label="Stored mean NDVI" value={fmt(persisted.observation.meanNdvi, 3)} tone={persisted.observation.status === 'available' ? 'good' : 'warn'} />
                    <Metric label="Stored median NDVI" value={fmt(persisted.observation.medianNdvi, 3)} />
                    <Metric label="Stored valid coverage" value={fmt(persisted.observation.validCoveragePercent)} unit="%" />
                    <Metric label="Stored valid pixels" value={`${persisted.observation.validPixelCount} / ${persisted.observation.intersectingPixelCount}`} />
                  </div>
                  {persisted.observation.status !== 'available' && (
                    <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">The latest stored composite did not meet its quality thresholds; no mean or median is published.</p>
                  )}
                  {persisted.baseline && (
                    <p className="mt-3 text-xs text-gray-600 dark:text-gray-300">
                      Stored baseline for {dayLabel(persisted.baseline.targetDate)}: {persisted.baseline.status.replaceAll('-', ' ')} · anomaly {fmt(persisted.baseline.anomaly, 3)} · VCI {fmt(persisted.baseline.vci, 1)} · {persisted.baseline.sampleCount}/{persisted.baseline.candidateCount} usable years.
                    </p>
                  )}
                  <p className="mt-3 text-[11px] text-gray-500">
                    {persisted.observation.sourceName} · <a href={persisted.observation.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">source</a> · {persisted.product ?? 'MODIS'} · catalog latest {persisted.latestAvailableCompositeDate ? dayLabel(persisted.latestAvailableCompositeDate) : 'not recorded'} · {persisted.observation.sourceLicense}
                  </p>
                  <p className="mt-1 text-[11px] text-gray-500">{persisted.observation.methodology}</p>
                </>
              )}
              {persisted.operationsAvailable === false && <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">Sync-run monitoring is unavailable; database summary data are still shown only when valid.</p>}
              {persisted.operations && (
                <div className="mt-4 border-t border-gray-100 pt-3 text-xs text-gray-600 dark:border-zinc-800 dark:text-gray-300">
                  <p>Last sync attempt: {persisted.operations.lastAttempt ? `${persisted.operations.lastAttempt.status} · ${persisted.operations.lastAttempt.finishedAt ? new Date(persisted.operations.lastAttempt.finishedAt).toLocaleString() : 'unfinished'}` : 'not recorded'} · latest successful sync: {persisted.operations.lastSuccessfulAt ? new Date(persisted.operations.lastSuccessfulAt).toLocaleString() : 'not recorded'} · latest failed/partial sync: {persisted.operations.lastFailedAt ? new Date(persisted.operations.lastFailedAt).toLocaleString() : 'none recorded'}.</p>
                  {persisted.operations.lastError && <p className="mt-1">Latest sync issue: {persisted.operations.lastError}</p>}
                  <p className="mt-1">Latest sync retrieved {persisted.operations.observationsRetrieved ?? '—'} composites ({persisted.operations.validObservationCount ?? '—'} quality-valid); valid area coverage {fmt(persisted.operations.validAreaCoveragePercent)}%.</p>
                  <p className="mt-1">
                    ORNL response time: {persisted.operations.providerResponse
                      ? `${persisted.operations.providerResponse.meanMs} ms mean, ${persisted.operations.providerResponse.maxMs} ms max across ${persisted.operations.providerResponse.attempts} HTTP attempts`
                      : 'not recorded'}.
                    {persisted.operations.failedAreas.length > 0 ? ` Failed area: ${persisted.operations.failedAreas.join(', ')}.` : ''}
                    {persisted.operations.unsupportedAreas.length > 0 ? ` Not processed: ${persisted.operations.unsupportedAreas.join(', ')}.` : ''}
                  </p>
                </div>
              )}
            </>
          )}
        </Panel>
      )}

      {loading && <Loading label="Fetching and screening MODIS area observations" />}
      {result && !loading && (
        <>
          <Panel
            title={`${result.area.label} · ${result.currentStatus.replaceAll('-', ' ')}`}
            hint={`${result.area.areaKm2.toLocaleString('en-US', { maximumFractionDigits: 1 })} km² · area aggregate ${dayLabel(result.current?.date ?? result.observedDate)}${result.current?.date && result.current.date !== result.map.date ? ` · map pixels ${dayLabel(result.map.date)}` : ''} · ${result.spatialResolution.effectiveMeters.toFixed(1)} m effective grid`}
            right={<span className={`rounded-full px-2 py-1 text-[10px] font-bold ${result.freshness.stale ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{result.freshness.stale ? 'Stale observation' : `${result.freshness.daysSinceObservation} days old`}</span>}
          >
            <p className="mb-3 text-xs text-gray-500">{provenance?.servedFromCache ? 'Live analysis · all provider inputs served from connector cache.' : 'Live analysis · at least one provider input was retrieved for this request.'}</p>
            <button type="button" onClick={() => downloadAreaReport(result, provenance)} className="mb-3 rounded-lg border border-emerald-700 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/30">
              Download CSV report
            </button>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Area mean NDVI" value={fmt(result.current?.meanNdvi, 3)} tone={result.current?.status === 'available' ? 'good' : 'warn'} />
              <Metric label="Area median NDVI" value={fmt(result.current?.medianNdvi, 3)} />
              <Metric label="Valid area coverage" value={fmt(result.coverage.validAreaPercent)} unit="%" tone={result.coverage.validAreaPercent >= result.coverage.minimumValidAreaPercent ? 'good' : 'warn'} />
              <Metric label="Valid pixels" value={`${result.coverage.validPixelCount} / ${result.coverage.intersectingPixelCount}`} />
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Metric label="Boundary grid coverage" value={fmt(result.coverage.gridAreaPercent)} unit="%" />
              <Metric label="NDVI anomaly" value={fmt(result.baseline.anomaly, 3)} tone={result.baseline.anomaly !== null && result.baseline.anomaly < 0 ? 'warn' : undefined} />
              <Metric label="Vegetation Condition Index" value={fmt(result.baseline.vci, 1)} unit={result.baseline.vci === null ? undefined : '/ 100'} />
            </div>
            {result.currentStatus !== 'available' && (
              <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">
                No area mean is published for this composite because it did not meet all stated coverage and quality thresholds.
              </p>
            )}
            {includeBaseline && (
              <p className="mt-3 text-xs text-gray-600 dark:text-gray-300">
                Baseline: {result.baseline.status.replaceAll('-', ' ')} · {result.baseline.sampleCount}/{result.baseline.candidateCount} usable years · {result.baseline.reason}
              </p>
            )}
            <div className="mt-3"><ProvenanceLabel provenance={provenance} context="boundary-based MODIS area analysis" /></div>
          </Panel>

          <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Clipped NDVI pixel map" hint={`Quality-screened MOD13Q1 pixel observations · ${dayLabel(result.map.date)} · no sub-pixel values`}>
              <VegetationPixelMap cells={result.map.cells} sampled={result.map.sampled} />
              <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-gray-500">
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-amber-700" />low greenness</span>
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-yellow-500" />low–moderate</span>
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-lime-500" />moderate</span>
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-green-700" />higher</span>
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-gray-400" />excluded / missing</span>
              </div>
            </Panel>
            <Panel title="Recent area trend" hint="Each point is a 16-day composite area mean; monthly grouping uses only available composites.">
              <TrendChart rows={trendRows} title="Recent area mean NDVI by MODIS composite" />
              <div className="mt-3 flex flex-wrap gap-2">
                {result.monthlyAggregates.map((item) => (
                  <span key={item.month} className="rounded-lg bg-gray-50 px-2.5 py-1.5 text-xs dark:bg-zinc-800">
                    {item.month}: {fmt(item.meanNdvi, 3)} ({item.acceptedComposites} composites)
                  </span>
                ))}
              </div>
            </Panel>
          </div>

          {includeBaseline && (
            <Panel title="Same-season 2001–2020 reference" hint="Each point is a boundary-level mean from the nearest composite within ±8 days of the target season; failed or low-coverage years are omitted, not filled.">
              <TrendChart rows={baselineRows} title="Same-season annual NDVI baseline from 2001 to 2020" />
            </Panel>
          )}

          {comparisons.length > 1 && (
            <Panel title="Area comparison" hint="Compare only observed area summaries; observation dates and valid coverage remain visible for each boundary.">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead><tr className="border-b border-gray-200 text-[10px] uppercase tracking-wider text-gray-400 dark:border-zinc-800"><th className="py-2 pr-3">Area</th><th className="py-2 pr-3">Observation</th><th className="py-2 pr-3">Mean NDVI</th><th className="py-2 pr-3">Anomaly</th><th className="py-2 pr-3">VCI</th><th className="py-2">Valid area</th></tr></thead>
                  <tbody>
                    {comparisons.map((item) => (
                      <tr key={item.area.label} className="border-b border-gray-100 dark:border-zinc-800">
                        <td className="py-2 pr-3 font-semibold">{item.area.label}</td>
                        <td className="py-2 pr-3">{dayLabel(item.current?.date ?? item.observedDate)}</td>
                        <td className="py-2 pr-3">{fmt(item.current?.meanNdvi, 3)}</td>
                        <td className="py-2 pr-3">{fmt(item.baseline.anomaly, 3)}</td>
                        <td className="py-2 pr-3">{fmt(item.baseline.vci, 1)}</td>
                        <td className="py-2">{fmt(item.coverage.validAreaPercent)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          <Panel title="Method and limits" hint={`${result.product} · ${result.temporalResolutionDays}-day composites · latest catalog date ${dayLabel(result.latestAvailableDate)}`}>
            <ul className="space-y-1.5 text-xs text-gray-600 dark:text-gray-300">
              {result.limitations.map((limitation) => <li key={limitation}>• {limitation}</li>)}
              <li>
                Boundary source: {result.area.boundarySource}; revision {result.area.boundaryRevision ?? 'user-supplied'}; {result.area.boundaryLicense}
                {result.area.boundaryRevision && <> <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="underline">CC BY 4.0 terms</a></>}
              </li>
              <li>
                Product citation: <a href="https://doi.org/10.5067/MODIS/MOD13Q1.061" target="_blank" rel="noopener noreferrer" className="underline">MOD13Q1.061 DOI</a>; subset-service citation: <a href="https://doi.org/10.3334/ORNLDAAC/1600" target="_blank" rel="noopener noreferrer" className="underline">ORNL REST service DOI</a>. The Global Subsets Tool citation page separately lists <a href="https://doi.org/10.3334/ORNLDAAC/1379" target="_blank" rel="noopener noreferrer" className="underline">DOI 10.3334/ORNLDAAC/1379</a>.
              </li>
            </ul>
          </Panel>
        </>
      )}
    </div>
  );
}
