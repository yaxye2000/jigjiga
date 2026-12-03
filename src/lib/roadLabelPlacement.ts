/**
 * Named centerline geometry helpers for along-line road labeling (Adindan metres).
 */

export type NamedRoadLine = {
  id: string;
  name: string;
  /** GeoJSON order: [easting, northing][] */
  coords: [number, number][];
  official: boolean;
  length: number;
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

function minLabelLength(hier: string, sample: boolean): number {
  if (!sample) return 80;
  if (hier === 'Principal Arterial Street' || hier === 'Express way') return 100;
  if (hier === 'Sub Arterial Street') return 120;
  if (hier === 'Collector Road') return 140;
  return 220; // Local samples — only longer ones get labels
}

/** Cap sample labels so redraw stays smooth; official names always included. */
const MAX_SAMPLE_LABELS = 90;

/**
 * One primary centreline per road name.
 * Official names always; samples limited to longer / higher-class roads.
 */
export function collectNamedRoadLines(fc: GeoJSON.FeatureCollection): NamedRoadLine[] {
  const best = new Map<
    string,
    { id: string; coords: [number, number][]; len: number; official: boolean }
  >();

  for (const f of fc.features) {
    const name = String(f.properties?.Road_Name ?? '').trim();
    if (!name || !f.geometry) continue;
    const coords = longestLine(f.geometry);
    if (!coords || coords.length < 2) continue;
    const len = lineLength(coords);
    const hier = String(f.properties?.Road_Hiera ?? f.properties?.Layer ?? '').trim();
    const sample = Number(f.properties?.Sample_Road) === 1;
    if (len < minLabelLength(hier, sample)) continue;

    const oid = Number(f.properties?.OBJECTID ?? f.properties?.OBJECTID_1 ?? 0);
    const prev = best.get(name);
    if (!prev || len > prev.len) {
      best.set(name, {
        id: `road-${oid}`,
        coords,
        len,
        official: !sample,
      });
    }
  }

  const all = [...best.entries()].map(([name, v]) => ({
    id: v.id,
    name,
    coords: v.coords,
    official: v.official,
    length: v.len,
  }));

  const official = all.filter((r) => r.official);
  const samples = all
    .filter((r) => !r.official)
    .sort((a, b) => b.length - a.length)
    .slice(0, MAX_SAMPLE_LABELS);

  return [...official, ...samples];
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
