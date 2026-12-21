/** Public endpoints must never return stored provider or database error text. */
export function publicSyncError(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? 'The latest sync did not complete successfully.' : null;
}

export function publicSyncErrorCode(value: unknown): 'sync_failed' | null {
  return typeof value === 'string' && value.length > 0 ? 'sync_failed' : null;
}
