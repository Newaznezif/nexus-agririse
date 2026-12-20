/** Return a total only for a complete series of finite values. */
export function completeSum(values: (number | null)[], expected = values.length): number | null {
  if (expected <= 0 || values.length !== expected || values.some(v => v === null || !Number.isFinite(v))) return null;
  return values.reduce<number>((total, value) => total + (value as number), 0);
}

/** A full-day value for the current local day still includes the forecast. */
export function isForecastDay(date: string, localToday: string): boolean {
  return date >= localToday;
}
