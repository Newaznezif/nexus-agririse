/** Only the operator/scheduler secret authorizes synchronization diagnostics or writes. */
export function isSyncAuthorized(request: Request, expected: string | undefined): boolean {
  if (!expected || expected.length < 16) return false;
  const header = request.headers.get('authorization') ?? '';
  const candidate = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (candidate.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i += 1) difference |= candidate.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}
