/**
 * Named centerline geometry helpers for along-line road labeling (Adindan metres).
 * Dudahiddi pilot roads are prioritized so every short local can show a name.
 */

import { inDudahiddi } from './dudahiddi';

export type NamedRoadLine = {
  id: string;
  name: string;
  /** GeoJSON order: [easting, northing][] */
  coords: [number, number][];
  official: boolean;
  length: number;
  hierarchy: string;
  /** Local / small roads get a smaller label class. */
  small: boolean;
};

function lineLength(coords: [number, number][]): number {
  let len = 0;
  for (let i = 1; i < coords.length; i++) {
    len += Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]);
  }
  return len;
}

function longestLine(geom: GeoJSON.Geometry): [number, number][] | null {
  if (geom.type === 'LineString') return geom.coordinates as [number, number][];
  if (geom.type === 'MultiLineString') {
    let best: [number, number][] | null = null;
    let bestLen = -1;
    for (const part of geom.coordinates as [number, number][][]) {
      const len = lineLength(part);
      if (len > bestLen) {
        bestLen = len;
        best = part;
      }
    }
    return best;
  }
  return null;
}

function midInDudahiddi(coords: [number, number][]): boolean {
  const mid = coords[Math.floor(coords.length / 2)];
  return inDudahiddi(mid[0], mid[1]);
}

function isSmallRoad(hier: string): boolean {
  return hier === 'Local Road' || hier === '';
}

function minLabelLength(hier: string, sample: boolean, inDudah: boolean): number {
  if (!sample) return inDudah ? 35 : 80;
  if (inDudah) {
    // Show names on short Dudahiddi locals too.
    if (hier === 'Local Road') return 28;
    if (hier === 'Collector Road') return 40;
    return 55;
  }
  // Outside pilot: majors only (keep map quiet).
  if (hier === 'Principal Arterial Street' || hier === 'Express way') return 120;
  if (hier === 'Sub Arterial Street') return 140;
  return Number.POSITIVE_INFINITY;
}

const MAX_SAMPLE_OUTSIDE = 40;
const MAX_SAMPLE_DUDAH = 220;

/**
 * One primary centreline per road name.
 * Dudahiddi samples first so pilot streets keep visible names.
 */
export function collectNamedRoadLines(fc: GeoJSON.FeatureCollection): NamedRoadLine[] {
  const best = new Map<
    string,
    {
      id: string;
      coords: [number, number][];
      len: number;
      official: boolean;
      hierarchy: string;
      inDudah: boolean;
    }
  >();

  for (const f of fc.features) {
    const name = String(f.properties?.Road_Name ?? '')
      .replace(/\b\d+[A-Za-z]?\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!name || !f.geometry) continue;
    const coords = longestLine(f.geometry);
    if (!coords || coords.length < 2) continue;
    const len = lineLength(coords);
    const hier = String(f.properties?.Road_Hiera ?? f.properties?.Layer ?? '').trim();
    const sample = Number(f.properties?.Sample_Road) === 1;
    const inDudah = midInDudahiddi(coords);
    if (len < minLabelLength(hier, sample, inDudah)) continue;

    const oid = Number(f.properties?.OBJECTID ?? f.properties?.OBJECTID_1 ?? 0);
    const prev = best.get(name);
    // Prefer Dudahiddi geometry when the same sample name appears elsewhere.
    if (
      !prev ||
      (inDudah && !prev.inDudah) ||
      (inDudah === prev.inDudah && len > prev.len)
    ) {
      best.set(name, {
        id: `road-${oid}`,
        coords,
        len,
        official: !sample,
        hierarchy: hier || 'Local Road',
        inDudah,
      });
    }
  }

  const all = [...best.entries()].map(([name, v]) => ({
    id: v.id,
    name,
    coords: v.coords,
    official: v.official,
    length: v.len,
    hierarchy: v.hierarchy,
    small: isSmallRoad(v.hierarchy),
    inDudah: v.inDudah,
  }));

  const official = all.filter((r) => r.official);
  const dudahSamples = all
    .filter((r) => !r.official && r.inDudah)
    .sort((a, b) => b.length - a.length)
    .slice(0, MAX_SAMPLE_DUDAH);
  const outsideSamples = all
    .filter((r) => !r.official && !r.inDudah)
    .sort((a, b) => b.length - a.length)
    .slice(0, MAX_SAMPLE_OUTSIDE);

  return [...official, ...dudahSamples, ...outsideSamples].map(
    ({ inDudah: _inDudah, ...rest }) => rest,
  );
}

/**
 * Orient path so text reads L→R on screen (easting increases left→right).
 * Leaflet: LatLng(northing, easting) → screen x grows with easting.
 */
export function orientLineForLabel(coords: [number, number][]): [number, number][] {
  if (coords.length < 2) return coords;
  const a = coords[0];
  const b = coords[coords.length - 1];
  if (b[0] < a[0]) return [...coords].reverse();
  return coords;
}
