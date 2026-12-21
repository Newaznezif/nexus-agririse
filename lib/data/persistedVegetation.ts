import { getVegetationFreshness, parsePersistedAreaBaseline, parsePersistedAreaObservation } from './vegetationMonitoring';

type ReadResult = { data: unknown; error: unknown };

/** Validate database results before exposing a stored snapshot. */
export function evaluatePersistedVegetation(
  observationResult: ReadResult,
  baselineResult: ReadResult,
  catalogResult: ReadResult,
  now: number,
) {
  if (observationResult.error || baselineResult.error || catalogResult.error) {
    return { ok: false as const, state: 'unavailable' as const, reason: 'Vegetation tables are not readable through the configured database API; live analysis is being used.' };
  }
  const observation = observationResult.data ? parsePersistedAreaObservation(observationResult.data) : null;
  const baseline = baselineResult.data ? parsePersistedAreaBaseline(baselineResult.data) : null;
  const catalog = catalogResult.data as { observed_on?: unknown } | null;
  const date = catalog?.observed_on;
  const validDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
  if ((observationResult.data && !observation) || (baselineResult.data && !baseline)
    || (catalogResult.data && !validDate)
    || (observation && !getVegetationFreshness(observation.observedOn, now))
    || (baseline && !getVegetationFreshness(baseline.targetDate, now))
    || (validDate && !getVegetationFreshness(date, now))) {
    return { ok: false as const, state: 'invalid' as const, reason: 'A stored row failed validation and was withheld from display; live analysis is being used.' };
  }
  const usable = observation?.status === 'available';
  const freshness = usable ? getVegetationFreshness(observation.observedOn, now) : null;
  const state = !observation ? 'no_data' : !usable ? 'unavailable' : freshness?.stale ? 'stale' : 'available';
  return { ok: true as const, state, observation, baseline, freshness, latestAvailableCompositeDate: validDate ? date : null };
}
