import type { NextResponse } from 'next/server';

import { errorResponse, numberParam, stringParam, withExtras } from '@/lib/data/api';
import { isWithinEthiopia, resolveLocation } from '@/lib/data/locations';
import { getClimateIndices } from '@/lib/data/climateIndices';
import { validateCoordinate } from '@/lib/data/openMeteo';

/** GET /api/data/climate-indices — SPI and ET0-based SPEI from the 1991–2020 baseline. */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const rawLat = numberParam(url, 'lat');
  const rawLon = numberParam(url, 'lon');
  if ((rawLat === null) !== (rawLon === null)) {
    return errorResponse({ code: 'bad_input', message: 'Provide both lat and lon, or neither' });
  }
  if (rawLat !== null && Number.isNaN(rawLat)) {
    return errorResponse({ code: 'bad_input', message: 'lat must be a number' });
  }
  if (rawLon !== null && Number.isNaN(rawLon)) {
    return errorResponse({ code: 'bad_input', message: 'lon must be a number' });
  }

  const resolved = resolveLocation({
    latitude: rawLat,
    longitude: rawLon,
    place: stringParam(url, 'place'),
    marketId: stringParam(url, 'market'),
  });
  if (!resolved.ok) return errorResponse(resolved.error);

  const coords = validateCoordinate(resolved.location.latitude, resolved.location.longitude);
  if ('code' in coords) return errorResponse(coords);

  const result = await getClimateIndices(resolved.location);
  return withExtras(result, { withinEthiopia: isWithinEthiopia(coords.latitude, coords.longitude) }, 24 * 3600);
}
