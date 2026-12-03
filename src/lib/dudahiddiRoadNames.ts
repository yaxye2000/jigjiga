/**
 * Official Dudahiddi road names mapped onto planning centerline OBJECTIDs.
 * Names apply in Adindan metres (EPSG:20138) — geometries unchanged.
 *
 * Primary segments chosen among the longest Principal / Sub-Arterial /
 * Collector roads whose midpoint falls in the Dudahiddi ortho box.
 */

export type NamedRoad = {
  objectId: number;
  name: string;
  /** Optional extra centerline OBJECTIDs that continue the same named road. */
  aliases?: number[];
};

/** Ordered Dudahiddi named roads (user-provided). */
export const DUDAHIDDI_NAMED_ROADS: NamedRoad[] = [
  { objectId: 341, name: 'Wadada Weyn', aliases: [13] },
  { objectId: 2192, name: 'Wadada Sh. Nur Cise' },
  { objectId: 8, name: 'Wadada Ayarhaylka' },
  { objectId: 2217, name: 'Wadada Lanta Hawada', aliases: [1680] },
  { objectId: 18, name: 'Wadada Cabdisalan' },
  { objectId: 2054, name: 'Wadada Xamda Hotel', aliases: [44] },
  { objectId: 1646, name: 'Wadada Referalka' },
];

const nameByObjectId = (() => {
  const m = new Map<number, string>();
  for (const r of DUDAHIDDI_NAMED_ROADS) {
    m.set(r.objectId, r.name);
    for (const a of r.aliases ?? []) m.set(a, r.name);
  }
  return m;
})();

export function dudahiddiRoadName(objectId: number): string | null {
  return nameByObjectId.get(objectId) ?? null;
}

/** Stamp Road_Name on centerline features for map labels + addressing. */
export function applyDudahiddiRoadNames(
  fc: GeoJSON.FeatureCollection,
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: fc.features.map((f) => {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const oid = Number(p.OBJECTID ?? p.OBJECTID_1);
      const name = Number.isFinite(oid) ? dudahiddiRoadName(oid) : null;
      if (!name) return f;
      return {
        ...f,
        properties: {
          ...p,
          Road_Name: name,
          Named_Road: 1,
        },
      };
    }),
  };
}

export type RoadAddress = {
  id: string;
  objectId: number;
  name: string;
  hierarchy: string;
  lng: number;
  lat: number;
};

export function buildNamedRoadAddresses(
  roads: { objectId: number; hierarchy: string; name: string; lines: [number, number][][] }[],
): RoadAddress[] {
  const out: RoadAddress[] = [];
  const seen = new Set<string>();

  for (const road of roads) {
    const official = dudahiddiRoadName(road.objectId);
    if (!official) continue;
    if (seen.has(official)) continue;
    seen.add(official);

    const line = road.lines[0];
    if (!line?.length) continue;
    const mid = line[Math.floor(line.length / 2)];
    out.push({
      id: `ROAD-${road.objectId}`,
      objectId: road.objectId,
      name: official,
      hierarchy: road.hierarchy,
      lng: mid[0],
      lat: mid[1],
    });
  }

  return out;
}
