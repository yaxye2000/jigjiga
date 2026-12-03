/**
 * Named centerline geometry helpers for along-line road labeling (Adindan metres).
 */

export type NamedRoadLine = {
  id: string;
  name: string;
  /** GeoJSON order: [easting, northing][] */
  coords: [number, number][];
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

/** One primary centreline per road name (longest segment wins). */
export function collectNamedRoadLines(fc: GeoJSON.FeatureCollection): NamedRoadLine[] {
  const best = new Map<string, { id: string; coords: [number, number][]; len: number }>();

  for (const f of fc.features) {
    const name = String(f.properties?.Road_Name ?? '').trim();
    if (!name || !f.geometry) continue;
    const coords = longestLine(f.geometry);
    if (!coords || coords.length < 2) continue;
    const len = lineLength(coords);
    if (len < 80) continue;

    const oid = Number(f.properties?.OBJECTID ?? f.properties?.OBJECTID_1 ?? 0);
    const prev = best.get(name);
    if (!prev || len > prev.len) {
      best.set(name, { id: `road-${oid}`, coords, len });
    }
  }

  return [...best.entries()].map(([name, v]) => ({
    id: v.id,
    name,
    coords: v.coords,
  }));
}

/**
 * Orient path so text reads L→R on screen (easting increases left→right).
 * Leaflet: LatLng(northing, easting) → screen x grows with easting.
 */
export function orientLineForLabel(coords: [number, number][]): [number, number][] {
  if (coords.length < 2) return coords;
  const a = coords[0];
  const b = coords[coords.length - 1];
  // If overall run goes west, reverse so textPath flows eastward / readable
  if (b[0] < a[0]) return [...coords].reverse();
  return coords;
}
