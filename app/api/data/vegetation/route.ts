import type { NextResponse } from 'next/server';

import { badRequest, booleanParam, numberParam, withExtras } from '@/lib/data/api';
import { getModisVegetationHistory } from '@/lib/data/modisNdvi';
import { isWithinEthiopia } from '@/lib/data/locations';
import { validateCoordinate } from '@/lib/data/openMeteo';

export const maxDuration = 60;

/** GET /api/data/vegetation?lat=...&lon=... — latest quality-filtered MOD13Q1 observations for one pixel. */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const latitude = numberParam(url, 'lat');
  const longitude = numberParam(url, 'lon');
  if (latitude === null || longitude === null || Number.isNaN(latitude) || Number.isNaN(longitude)) {
    return badRequest('Provide numeric lat and lon coordinates.');
  }

  const coordinate = validateCoordinate(latitude, longitude);
  if ('code' in coordinate) return badRequest(coordinate.message);
  if (!isWithinEthiopia(coordinate.latitude, coordinate.longitude)) {
    return badRequest('Vegetation sampling is currently limited to coordinates within Ethiopia.');
  }

  return withExtras(
    await getModisVegetationHistory(coordinate.latitude, coordinate.longitude, booleanParam(url, 'baseline')),
    { withinEthiopia: true },
    6 * 3600,
  );
}
