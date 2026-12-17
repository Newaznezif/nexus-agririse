import { NextResponse, type NextRequest } from 'next/server';

import { badRequest, booleanParam, fromConnector } from '@/lib/data/api';
import { getEthiopiaAdm1Boundaries, getEthiopiaAdm1CountryArea } from '@/lib/data/vegetationBoundaries';
import { ETHIOPIA_ADM1_BOUNDARIES, ETHIOPIA_ADM1_NAMES } from '@/lib/data/vegetationAreas';
import { getModisAreaVegetation } from '@/lib/data/modisNdvi';
import {
  getVegetationAreaSubsetPlan,
  isVegetationAreaContainedBy,
  prepareVegetationArea,
  validateVegetationAreaGeometry,
} from '@/lib/data/vegetationSpatialMath';

export const maxDuration = 60;

const MAX_PROJECT_BODY_BYTES = 512 * 1024;
const MAX_LABEL_LENGTH = 120;
const ADM1_BOUNDARY_SOURCE = `${ETHIOPIA_ADM1_BOUNDARIES.source}; geoBoundaries ${ETHIOPIA_ADM1_BOUNDARIES.boundaryId}`;

type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; status: number; message: string };

async function readJsonBody(request: Request): Promise<JsonBodyResult> {
  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null) {
    if (!/^\d+$/.test(declaredLength)) return { ok: false, status: 400, message: 'Content-Length must be a non-negative integer.' };
    if (Number(declaredLength) > MAX_PROJECT_BODY_BYTES) {
      return { ok: false, status: 413, message: `Project GeoJSON must be no larger than ${MAX_PROJECT_BODY_BYTES.toLocaleString()} bytes.` };
    }
  }
  if (!request.body) return { ok: false, status: 400, message: 'Provide a JSON request body containing a project boundary.' };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let result: ReadableStreamReadResult<Uint8Array>;
    try {
      result = await reader.read();
    } catch {
      return { ok: false, status: 400, message: 'The request body could not be read.' };
    }
    if (result.done) break;
    total += result.value.byteLength;
    if (total > MAX_PROJECT_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return { ok: false, status: 413, message: `Project GeoJSON must be no larger than ${MAX_PROJECT_BODY_BYTES.toLocaleString()} bytes.` };
    }
    chunks.push(result.value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as unknown };
  } catch {
    return { ok: false, status: 400, message: 'The request body is not valid JSON.' };
  }
}

function requestError(message: string, status = 400): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code: status === 413 ? 'payload_too_large' : 'bad_input', message }, provenance: null },
    { status, headers: { 'cache-control': 'no-store' } },
  );
}

function getAdmin1Name(request: NextRequest): string | null {
  const raw = request.nextUrl.searchParams.get('region');
  return raw?.trim() || null;
}

/** GET /api/data/vegetation/area?region=Addis%20Ababa&baseline=1 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const region = getAdmin1Name(request);
  if (!region || !ETHIOPIA_ADM1_NAMES.includes(region as (typeof ETHIOPIA_ADM1_NAMES)[number])) {
    return badRequest(`Choose one of the pinned 2016 ADM1 boundaries: ${ETHIOPIA_ADM1_NAMES.join(', ')}.`);
  }

  const boundaryResult = await getEthiopiaAdm1Boundaries();
  if (!boundaryResult.ok) {
    const status = boundaryResult.error.code === 'parse_failed' ? 502 : 503;
    return NextResponse.json(
      { ok: false, error: boundaryResult.error, provenance: null },
      { status, headers: { 'cache-control': 'no-store' } },
    );
  }
  const boundary = boundaryResult.value.find((item) => item.name === region);
  if (!boundary) return badRequest('The selected region is not present in the pinned geoBoundaries ADM1 file.');

  return fromConnector(
    await getModisAreaVegetation({
      label: boundary.name,
      scope: 'admin1',
      boundaryId: boundary.shapeId,
      geometry: boundary.geometry,
      boundarySource: ADM1_BOUNDARY_SOURCE,
      boundaryRevision: ETHIOPIA_ADM1_BOUNDARIES.revision,
      boundaryLicense: ETHIOPIA_ADM1_BOUNDARIES.license,
    }, booleanParam(request.nextUrl, 'baseline')),
    6 * 60 * 60,
  );
}

/** POST /api/data/vegetation/area?baseline=1 — aggregate a user-supplied project polygon. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') return requestError('Send the project boundary as application/json.', 415);

  const body = await readJsonBody(request);
  if (!body.ok) return requestError(body.message, body.status);
  if (!body.value || typeof body.value !== 'object' || Array.isArray(body.value)) {
    return badRequest('Provide an object with a name and a Polygon, MultiPolygon, or polygon Feature in geometry.');
  }

  const raw = body.value as { name?: unknown; geometry?: unknown };
  if (typeof raw.name !== 'string' || raw.name.trim().length < 1 || raw.name.trim().length > MAX_LABEL_LENGTH) {
    return badRequest(`Project name must contain 1–${MAX_LABEL_LENGTH} characters.`);
  }
  const validated = validateVegetationAreaGeometry(raw.geometry);
  if (!validated.ok) return badRequest(validated.message);
  const projectArea = prepareVegetationArea(validated.geometry);
  if (!projectArea.ok) return badRequest(projectArea.message);
  const subsetPlan = getVegetationAreaSubsetPlan(projectArea.area);
  if (!subsetPlan.ok) return badRequest(subsetPlan.message);

  const countryArea = await getEthiopiaAdm1CountryArea();
  if (!countryArea.ok) return requestError('The pinned Ethiopia administrative boundary could not be verified; project-area analysis is unavailable.', 503);
  const containment = isVegetationAreaContainedBy(projectArea.area, countryArea.value);
  if (!containment.ok) return requestError('The project boundary could not be checked against the pinned Ethiopia boundary.', 422);
  if (!containment.contained) {
    return badRequest('The complete project polygon must be inside the pinned 2016 Ethiopia administrative boundary.');
  }

  const result = await getModisAreaVegetation({
    label: raw.name.trim(),
    scope: 'project',
    boundaryId: null,
    geometry: validated.geometry,
    boundarySource: 'User-provided project GeoJSON',
    boundaryRevision: null,
    boundaryLicense: 'User-supplied; source and reuse rights have not been independently verified.',
  }, booleanParam(request.nextUrl, 'baseline'));
  const response = fromConnector(result, 0);
  response.headers.set('cache-control', 'no-store');
  return response;
}
