/**
 * Official + sample road names on planning centerlines (EPSG:20138).
 * Official names keep government labels; all other roads get sample names
 * so the map can show named centerlines everywhere.
 */

import { inDudahiddi } from './dudahiddi';

export type NamedRoad = {
  objectId: number;
  name: string;
  /** Optional extra centerline OBJECTIDs that continue the same named road. */
  aliases?: number[];
};

/** City-center arterials — jump buttons + map labels. */
export const CITY_CENTER_ROAD_NAMES = [
  'Wadada Weyn',
  'Wadada Dakhtarka',
  'Wadada Qumadaha',
  'Wadada Kililka',
] as const;

export const DUDAHIDDI_NAMED_ROADS: NamedRoad[] = [
  // —— City center (labels 1–4) ——
  {
    objectId: 1,
    name: 'Wadada Weyn',
    aliases: [9, 10, 884, 341, 13],
  },
  {
    objectId: 8,
    name: 'Wadada Dakhtarka',
    aliases: [47, 1681],
  },
  {
    objectId: 1679,
    name: 'Wadada Qumadaha',
  },
  {
    objectId: 1949,
    name: 'Wadada Kililka',
    aliases: [35],
  },

  // —— Dudahiddi / neighbourhood ——
  { objectId: 2192, name: 'Wadada Sh. Nur Cise' },
  { objectId: 2217, name: 'Wadada Lanta Hawada', aliases: [1680] },
  { objectId: 18, name: 'Wadada Cabdisalan' },
  { objectId: 2054, name: 'Wadada Xamda Hotel', aliases: [44] },
  { objectId: 1646, name: 'Wadada Referalka' },
];

/** Somali-style sample stems — never expose raw GIS OBJECTIDs in the UI. */
const SAMPLE_STEMS = [
  'Suuqa',
  'Iskuulka',
  'Masjidka',
  'Isbitaalka',
  'Garoonka',
  'Xafiiska',
  'Beeraha',
  'Badda',
  'Buurta',
  'Webiga',
  'Geedka',
  'Nabad',
  'Hormar',
  'Wadajir',
  'Hogol',
  'Qaranka',
  'Gobolka',
  'Degmada',
  'Xaafadda',
  'Suuqyada',
  'Ifiin',
  'Barwaaqo',
  'Horumar',
  'Midnimo',
  'Danwadaag',
  'Horseed',
  'Towfiiq',
  'Kulmiye',
  'Nasteexo',
  'Guul',
] as const;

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

function hierarchyPrefix(hier: string): string {
  if (hier === 'Express way') return 'Wadada Degdegga';
  if (hier === 'Principal Arterial Street') return 'Wadada Guud';
  if (hier === 'Sub Arterial Street') return 'Wadada Faraca';
  if (hier === 'Collector Road') return 'Wadada Ururka';
  return 'Jidka';
}

/**
 * Road/street display name only — strip every numeric serial
 * ("Jidka Kulmiye 1721", "Local 327", "Road 12A" → name words only).
 */
export function roadNameOnly(name: string): string {
  return String(name ?? '')
    .replace(/\b\d+[A-Za-z]?\b/g, ' ')
    .replace(/[|/·•]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Sample display name — prefix + stem only (no numbers), never the raw OBJECTID.
 * Example: "Jidka Geedka" not "Jidka Geedka 12".
 */
export function sampleRoadName(hierarchy: string, objectId: number): string {
  const hier = hierarchy.trim() || 'Local Road';
  const prefix = hierarchyPrefix(hier);
  const id = Math.abs(Number.isFinite(objectId) ? objectId : 0);
  const stem = SAMPLE_STEMS[id % SAMPLE_STEMS.length];
  return `${prefix} ${stem}`;
}

/** Stamp official + sample Road_Name on every centerline for labels/search. */
export function applyDudahiddiRoadNames(
  fc: GeoJSON.FeatureCollection,
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: fc.features.map((f, i) => {
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const oid = Number(p.OBJECTID ?? p.OBJECTID_1 ?? i + 1);
      const hier = String(p.Road_Hiera ?? p.Layer ?? '').trim() || 'Local Road';
      const official = Number.isFinite(oid) ? dudahiddiRoadName(oid) : null;
      if (official) {
        return {
          ...f,
          properties: {
            ...p,
            Road_Name: roadNameOnly(official),
            Named_Road: 1,
            Sample_Road: 0,
          },
        };
      }
      const sample = sampleRoadName(hier, Number.isFinite(oid) ? oid : i + 1);
      return {
        ...f,
        properties: {
          ...p,
          Road_Name: roadNameOnly(sample),
          Named_Road: 1,
          Sample_Road: 1,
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
  const byOid = new Map<number, (typeof roads)[number]>();
  for (const road of roads) {
    if (!byOid.has(road.objectId)) byOid.set(road.objectId, road);
  }

  const out: RoadAddress[] = [];
  const seen = new Set<string>();

  // Official names first (stable fly-to / search).
  for (const named of DUDAHIDDI_NAMED_ROADS) {
    if (seen.has(named.name)) continue;
    const ids = [named.objectId, ...(named.aliases ?? [])];
    let hit: (typeof roads)[number] | undefined;
    for (const oid of ids) {
      hit = byOid.get(oid);
      if (hit?.lines[0]?.length) break;
    }
    if (!hit?.lines[0]?.length) continue;
    seen.add(named.name);
    const line = hit.lines[0];
    const mid = line[Math.floor(line.length / 2)];
    out.push({
      id: `ROAD-${hit.objectId}`,
      objectId: hit.objectId,
      name: named.name,
      hierarchy: hit.hierarchy,
      lng: mid[0],
      lat: mid[1],
    });
  }

  // Sample-named roads for search — include Dudahiddi locals; majors elsewhere.
  for (const road of roads) {
    const cleanName = roadNameOnly(road.name);
    if (!cleanName || seen.has(cleanName)) continue;
    const official = dudahiddiRoadName(road.objectId);
    if (official) continue;
    const hier = road.hierarchy || 'Local Road';
    const line = road.lines[0];
    if (!line?.length) continue;
    const mid = line[Math.floor(line.length / 2)];
    const inDudah = inDudahiddi(mid[0], mid[1]);
    if (hier === 'Local Road' && !inDudah) continue;
    seen.add(cleanName);
    out.push({
      id: `ROAD-${road.objectId}`,
      objectId: road.objectId,
      name: cleanName,
      hierarchy: hier,
      lng: mid[0],
      lat: mid[1],
    });
  }

  return out;
}
