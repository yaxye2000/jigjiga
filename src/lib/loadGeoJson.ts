import { gunzipSync, strFromU8 } from 'fflate';

function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedPath = path.replace(/^\//, '');
  return `${normalizedBase}${normalizedPath}`;
}

function looksLikeJson(bytes: Uint8Array): boolean {
  for (let i = 0; i < Math.min(bytes.length, 64); i++) {
    const c = bytes[i];
    if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) continue;
    return c === 0x7b || c === 0x5b; // { or [
  }
  return false;
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

export async function loadGzipGeoJSON(path: string): Promise<GeoJSON.FeatureCollection> {
  const url = assetUrl(path);
  let res: Response;
  try {
    res = await fetch(url, { cache: 'force-cache' });
  } catch {
    throw new Error(
      `Network error loading ${url}. Start the app with npm run dev (or deploy to Netlify) — do not open the HTML file directly.`,
    );
  }

  if (!res.ok) {
    throw new Error(`Failed to load ${url} (HTTP ${res.status}). Check that the GeoJSON.gz files are in public/ and published with the site.`);
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length) {
    throw new Error(`Empty response for ${url}`);
  }

  let text: string;
  try {
    if (looksLikeJson(bytes)) {
      // Some hosts already decode Content-Encoding: gzip
      text = new TextDecoder().decode(bytes);
    } else {
      text = strFromU8(gunzipSync(bytes));
    }
  } catch (e) {
    const reason = e instanceof Error ? e.message : 'unknown';
    throw new Error(`Could not decompress ${url}: ${reason}`);
  }

  try {
    return JSON.parse(text) as GeoJSON.FeatureCollection;
  } catch {
    throw new Error(`Invalid GeoJSON after decompressing ${url}`);
  }
}

/** Load a gzip GeoJSON layer, or an empty FeatureCollection when the file is absent (404). */
export async function loadGzipGeoJSONOptional(
  path: string,
): Promise<GeoJSON.FeatureCollection> {
  const url = assetUrl(path);
  let res: Response;
  try {
    res = await fetch(url, { cache: 'force-cache' });
  } catch {
    return EMPTY_FC;
  }
  if (res.status === 404) return EMPTY_FC;
  if (!res.ok) {
    throw new Error(`Failed to load ${url} (HTTP ${res.status}).`);
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length) return EMPTY_FC;

  let text: string;
  try {
    text = looksLikeJson(bytes)
      ? new TextDecoder().decode(bytes)
      : strFromU8(gunzipSync(bytes));
  } catch (e) {
    const reason = e instanceof Error ? e.message : 'unknown';
    throw new Error(`Could not decompress ${url}: ${reason}`);
  }

  try {
    return JSON.parse(text) as GeoJSON.FeatureCollection;
  } catch {
    throw new Error(`Invalid GeoJSON after decompressing ${url}`);
  }
}

export const GIS_FILES = {
  centerline: 'centerline.geojson.gz',
  landuse: 'landuse.geojson.gz',
  detail_plan: 'detail_plan.geojson.gz',
  /** Official matched Dudahid parcels (EPSG:20138). */
  dudahid_matched: 'dudahid_matched.geojson.gz',
  /** Road-network faces (urban blocks) from centerline polygonize. */
  blocks: 'blocks.geojson.gz',
} as const;
