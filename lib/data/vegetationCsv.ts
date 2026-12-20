export interface VegetationAreaCsvInput {
  product: string;
  area: {
    label: string;
    scope: string;
    areaKm2: number;
    boundarySource: string;
    boundaryRevision: string | null;
    boundaryLicense: string;
  };
  spatialResolution: { nominalMeters: number; effectiveMeters: number };
  temporalResolutionDays: number;
  latestAvailableDate: string;
  observedDate: string;
  current: { meanNdvi: number | null; medianNdvi: number | null } | null;
  currentStatus: string;
  history: {
    date: string;
    status: string;
    aggregate: {
      meanNdvi: number | null;
      medianNdvi: number | null;
      validPixelCount: number;
      validCoveragePercent: number;
      gridCoveragePercent: number;
    } | null;
    error: { message: string } | null;
  }[];
  baseline: {
    period: string;
    minimumSamples: number;
    status: string;
    anomaly: number | null;
    vci: number | null;
    sampleCount: number;
    missingYears: number[];
    failedYears: number[];
    reason: string;
    observations: {
      year: number;
      date: string;
      status: string;
      meanNdvi: number | null;
      validPixelCount: number;
      validCoveragePercent: number;
    }[];
  };
  coverage: {
    validPixelCount: number;
    intersectingPixelCount: number;
    validAreaPercent: number;
    gridAreaPercent: number;
  };
  freshness: { retrievedAt: string };
  limitations: string[];
}

export interface VegetationCsvProvenance {
  source?: string | null;
  sourceUrl?: string | null;
}

export function createVegetationAreaCsv(
  result: VegetationAreaCsvInput,
  provenance: VegetationCsvProvenance | null,
): string {
  const rows: (string | number | null)[][] = [
    ['Nexus AgriRise — geographic vegetation report'],
    ['Area', result.area.label],
    ['Scope', result.area.scope],
    ['Boundary area (km²)', result.area.areaKm2],
    ['Boundary source', result.area.boundarySource],
    ['Boundary revision', result.area.boundaryRevision],
    ['Boundary licence', result.area.boundaryLicense],
    ['Product', result.product],
    ['Product citation', 'Didan, K. (2021). MODIS/Terra Vegetation Indices 16-Day L3 Global 250m SIN Grid V061. NASA LP DAAC. DOI 10.5067/MODIS/MOD13Q1.061'],
    ['Subset service citation', 'ORNL DAAC (2018). TESViS RESTful Web Service. DOI 10.3334/ORNLDAAC/1600'],
    ['Additional TESViS tool citation note', 'The ORNL DAAC citation page lists DOI 10.3334/ORNLDAAC/1379 for the Global Subsets Tool.'],
    ['Observation date', result.observedDate],
    ['Latest available catalog date', result.latestAvailableDate],
    ['Nominal resolution (m)', result.spatialResolution.nominalMeters],
    ['Effective grid resolution (m)', result.spatialResolution.effectiveMeters],
    ['Composite cadence (days)', result.temporalResolutionDays],
    ['Area status', result.currentStatus],
    ['Area mean NDVI', result.current?.meanNdvi ?? null],
    ['Area median NDVI', result.current?.medianNdvi ?? null],
    ['Valid intersecting pixels', result.coverage.validPixelCount],
    ['Intersecting pixels', result.coverage.intersectingPixelCount],
    ['Valid area coverage (%)', result.coverage.validAreaPercent],
    ['Grid area coverage (%)', result.coverage.gridAreaPercent],
    ['NDVI anomaly', result.baseline.anomaly],
    ['VCI', result.baseline.vci],
    ['Baseline period', result.baseline.period],
    ['Baseline status', result.baseline.status],
    ['Baseline valid samples', result.baseline.sampleCount],
    ['Baseline minimum samples', result.baseline.minimumSamples],
    ['Baseline years with no matching composite', result.baseline.missingYears.join('; ')],
    ['Baseline years with provider errors', result.baseline.failedYears.join('; ')],
    ['Baseline method', result.baseline.reason],
    ['Source', provenance?.source ?? 'NASA MODIS Terra MOD13Q1.061 via ORNL DAAC'],
    ['Source URL', provenance?.sourceUrl ?? 'https://modis.ornl.gov/data/modis_webservice.html'],
    ['Retrieved at', result.freshness.retrievedAt],
    ['Value kind', 'Observed; area statistics are derived from intersecting observations'],
    [],
    ['History date', 'Status', 'Mean NDVI', 'Median NDVI', 'Valid pixels', 'Valid coverage (%)', 'Grid coverage (%)', 'Provider error'],
    ...result.history.map((item) => [
      item.date,
      item.status,
      item.aggregate?.meanNdvi ?? null,
      item.aggregate?.medianNdvi ?? null,
      item.aggregate?.validPixelCount ?? 0,
      item.aggregate?.validCoveragePercent ?? 0,
      item.aggregate?.gridCoveragePercent ?? 0,
      item.error?.message ?? '',
    ]),
    [],
    ['Baseline year', 'Date', 'Status', 'Mean NDVI', 'Valid pixels', 'Valid coverage (%)'],
    ...result.baseline.observations.map((item) => [
      item.year,
      item.date,
      item.status,
      item.meanNdvi,
      item.validPixelCount,
      item.validCoveragePercent,
    ]),
    [],
    ['Method limitation', ...result.limitations],
  ];

  return rows.map((row) => row.map((value) => {
    const text = value === null || value === undefined ? '' : String(value);
    const safeText = typeof value === 'string' && /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeText.replaceAll('"', '""')}"`;
  }).join(',')).join('\r\n');
}
