/** JSON responses containing account-specific data must never be shared or stored. */
export function privateJson(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('cache-control', 'private, no-store');
  return Response.json(body, { ...init, headers });
}
