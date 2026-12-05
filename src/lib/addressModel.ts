import { inDudahiddi } from './dudahiddi';
import { roadNameOnly, sampleRoadName } from './dudahiddiRoadNames';

/** Honest registry status — no synthetic field-verification theatre. */
export type VerifyStatus = 'MATCHED' | 'UNMATCHED';

export type RoadRecord = {
  id: string;
  objectId: number;
  hierarchy: string;
  name: string;
  /** Dudahiddi official street name when mapped (e.g. Wadada Weyn). */
  officialName: string | null;
  lines: [number, number][][];
};

export type AddressRecord = {
  id: string;
  objectId: number;
  city: string;
  commune: string;
  street: string;
  streetId: string | null;
  siteNo: string;
  /** Urban block from road-network face (e.g. B-0142). */
  blockNo: string;
  zone: string;
  subcategory: string;
  detailLan: string;
  upi: string;
  building: string;
  entrance: string;
  status: VerifyStatus;
  issue: string;
  lng: number;
  lat: number;
  featureIndex: number;
  shapeArea: number | null;
  /** Matched registry fields (Dudahid_Matched_Only). */
  owner: string;
  fileNo: string;
  phone: string;
  matched: boolean;
};

/** Planar metres in Adindan UTM (coordinates are already projected). */
function meters(a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return Math.sqrt(dx * dx + dy * dy);
}

function projectOnSegment(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): { point: [number, number]; dist: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-18) return { point: a, dist: meters(p, a) };
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point: [number, number] = [a[0] + dx * t, a[1] + dy * t];
  return { point, dist: meters(p, point) };
}

type Seg = { road: RoadRecord; a: [number, number]; b: [number, number] };

function buildRoadIndex(roads: RoadRecord[]) {
  const cell = 200; // metres
  const buckets = new Map<string, number[]>();
  const segs: Seg[] = [];
  for (const road of roads) {
    for (const line of road.lines) {
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1] as [number, number];
        const b = line[i] as [number, number];
        const id = segs.length;
        segs.push({ road, a, b });
        const x0 = Math.floor(Math.min(a[0], b[0]) / cell);
        const x1 = Math.floor(Math.max(a[0], b[0]) / cell);
        const y0 = Math.floor(Math.min(a[1], b[1]) / cell);
        const y1 = Math.floor(Math.max(a[1], b[1]) / cell);
        for (let ix = x0; ix <= x1; ix++) {
          for (let iy = y0; iy <= y1; iy++) {
            const k = `${ix}:${iy}`;
            const bucket = buckets.get(k);
            if (bucket) bucket.push(id);
            else buckets.set(k, [id]);
          }
        }
      }
    }
  }
  return { cell, buckets, segs };
}

function nearestRoad(
  index: ReturnType<typeof buildRoadIndex>,
  p: [number, number],
  maxM = 220,
) {
  const pad = Math.ceil(maxM / index.cell) + 1;
  const ix0 = Math.floor(p[0] / index.cell);
  const iy0 = Math.floor(p[1] / index.cell);
  let best: { road: RoadRecord; dist: number } | null = null;
  const seen = new Set<number>();
  for (let ix = ix0 - pad; ix <= ix0 + pad; ix++) {
    for (let iy = iy0 - pad; iy <= iy0 + pad; iy++) {
      const bucket = index.buckets.get(`${ix}:${iy}`);
      if (!bucket) continue;
      for (const id of bucket) {
        if (seen.has(id)) continue;
        seen.add(id);
        const s = index.segs[id];
        const hit = projectOnSegment(p, s.a, s.b);
        if (!best || hit.dist < best.dist) best = { road: s.road, dist: hit.dist };
      }
    }
  }
  return best && best.dist <= maxM ? best : null;
}

/** Prefer official Dudahiddi street names; fall back to nearest centerline. */
function resolveStreet(
  allIndex: ReturnType<typeof buildRoadIndex>,
  namedIndex: ReturnType<typeof buildRoadIndex>,
  p: [number, number],
): { road: RoadRecord; dist: number } | null {
  const named = nearestRoad(namedIndex, p, 320);
  if (named) return named;
  return nearestRoad(allIndex, p, 220);
}

function ringCentroid(ring: number[][]): [number, number] | null {
  if (!ring?.length) return null;
  let x = 0;
  let y = 0;
  let n = 0;
  const end =
    ring.length > 1 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring.length - 1
      : ring.length;
  for (let i = 0; i < end; i++) {
    x += ring[i][0];
    y += ring[i][1];
    n += 1;
  }
  return n ? [x / n, y / n] : null;
}

export function featureCentroid(geom: GeoJSON.Geometry | null): [number, number] | null {
  if (!geom) return null;
  if (geom.type === 'Polygon') return ringCentroid(geom.coordinates[0]);
  if (geom.type === 'MultiPolygon') return ringCentroid(geom.coordinates[0][0]);
  if (geom.type === 'LineString') {
    const mid = geom.coordinates[Math.floor(geom.coordinates.length / 2)];
    return mid ? [mid[0], mid[1]] : null;
  }
  if (geom.type === 'MultiLineString') {
    const line = geom.coordinates[0];
    const mid = line[Math.floor(line.length / 2)];
    return mid ? [mid[0], mid[1]] : null;
  }
  return null;
}

function roadShortCode(hier: string, objectId: number): string {
  return sampleRoadName(hier, objectId);
}

function padSite(n: number): string {
  return String(n).padStart(5, '0');
}

function registryStatus(matched: boolean): VerifyStatus {
  return matched ? 'MATCHED' : 'UNMATCHED';
}

function issueFor(matched: boolean, owner: string): string {
  if (!matched) return 'Not in matched registry extract';
  return owner
    ? `Matched registry · ${owner}`
    : 'Matched Dudahiddi parcel · owner not on file';
}

export function buildRoads(fc: GeoJSON.FeatureCollection): RoadRecord[] {
  return fc.features.map((f, i) => {
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const oid = Number(p.OBJECTID ?? p.OBJECTID_1 ?? i + 1);
    const hier = String(p.Road_Hiera ?? p.Layer ?? '').trim();
    const named = roadNameOnly(String(p.Road_Name ?? '').trim());
    const geom = f.geometry;
    const lines: [number, number][][] =
      geom?.type === 'LineString'
        ? [geom.coordinates as [number, number][]]
        : geom?.type === 'MultiLineString'
          ? (geom.coordinates as [number, number][][])
          : [];
    // Unique id: OBJECTID alone can collide (e.g. 2128 Principal + Local).
    const fallback = roadNameOnly(roadShortCode(hier || 'Local Road', oid));
    return {
      id: `RD-${oid}-${i}`,
      objectId: oid,
      hierarchy: hier || 'Local Road',
      officialName: named || null,
      name: named || fallback,
      lines,
    };
  });
}

type BlockHit = {
  blockNo: string;
  ring: number[][];
  minE: number;
  minN: number;
  maxE: number;
  maxN: number;
};

function pointInRing(p: [number, number], ring: number[][]): boolean {
  // Ray cast in projected metres
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const dy = yj - yi;
    if (dy === 0) continue;
    const intersect =
      yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / dy + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildBlockIndex(blocksFC: GeoJSON.FeatureCollection | null) {
  const cell = 200;
  const buckets = new Map<string, number[]>();
  const blocks: BlockHit[] = [];
  if (!blocksFC) return { cell, buckets, blocks };

  for (const f of blocksFC.features) {
    const g = f.geometry;
    if (!g || g.type !== 'Polygon') continue;
    const ring = g.coordinates[0];
    if (!ring || ring.length < 4) continue;
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const blockNo = String(p.BLOCK_NO ?? '').trim();
    if (!blockNo) continue;
    let minE = Infinity;
    let minN = Infinity;
    let maxE = -Infinity;
    let maxN = -Infinity;
    for (const c of ring) {
      minE = Math.min(minE, c[0]);
      maxE = Math.max(maxE, c[0]);
      minN = Math.min(minN, c[1]);
      maxN = Math.max(maxN, c[1]);
    }
    const id = blocks.length;
    blocks.push({ blockNo, ring, minE, minN, maxE, maxN });
    const x0 = Math.floor(minE / cell);
    const x1 = Math.floor(maxE / cell);
    const y0 = Math.floor(minN / cell);
    const y1 = Math.floor(maxN / cell);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const k = `${x}:${y}`;
        const bucket = buckets.get(k);
        if (bucket) bucket.push(id);
        else buckets.set(k, [id]);
      }
    }
  }
  return { cell, buckets, blocks };
}

function resolveBlock(
  index: ReturnType<typeof buildBlockIndex>,
  p: [number, number],
): string {
  const ix = Math.floor(p[0] / index.cell);
  const iy = Math.floor(p[1] / index.cell);
  const seen = new Set<number>();
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const bucket = index.buckets.get(`${ix + dx}:${iy + dy}`);
      if (!bucket) continue;
      for (const id of bucket) {
        if (seen.has(id)) continue;
        seen.add(id);
        const b = index.blocks[id];
        if (p[0] < b.minE || p[0] > b.maxE || p[1] < b.minN || p[1] > b.maxN) continue;
        if (pointInRing(p, b.ring)) return b.blockNo;
      }
    }
  }
  return '';
}

function addressFromParcel(
  f: GeoJSON.Feature,
  i: number,
  index: ReturnType<typeof buildRoadIndex>,
  namedIndex: ReturnType<typeof buildRoadIndex>,
  blockIndex: ReturnType<typeof buildBlockIndex>,
): AddressRecord | null {
  const p = (f.properties ?? {}) as Record<string, unknown>;
  const oid = Number(p.OBJECTID ?? p.OBJECTID_1 ?? i + 1);
  const zone = String(p.General_La ?? '').trim() || 'UA';
  const c = featureCentroid(f.geometry);
  if (!c) return null;
  const snap = resolveStreet(index, namedIndex, c);
  const blockNo = resolveBlock(blockIndex, c);
  const matched =
    Number(p.Digitized) === 1 ||
    String(p.Source ?? '') === 'Dudahid_Matched_Only' ||
    p.RECORD_ID != null;
  const status = registryStatus(matched);
  const isDudah = matched || inDudahiddi(c[0], c[1]);
  const owner = String(p.Owner ?? p.OWNER_FULL_NAME ?? '').trim();
  const fileNo = String(p.File_No ?? p.FILE_NO_RAW ?? p.Site_No ?? '').trim();
  const phone = String(p.Phone ?? p.PHONE ?? '').trim();
  const namedStreet = roadNameOnly(String(p.Street_Name ?? '').trim());
  const siteNo = fileNo || String(p.Site_No ?? oid);
  const streetName =
    namedStreet ||
    roadNameOnly(snap?.road.officialName || '') ||
    roadNameOnly(snap?.road.name || '') ||
    'Unassigned access';
  return {
    id: matched ? `DH-${padSite(oid)}` : `JJG-${padSite(oid)}`,
    objectId: oid,
    city: 'Jigjiga',
    commune: isDudah ? 'Dudahiddi' : 'Jigjiga City',
    street: streetName,
    streetId: snap ? snap.road.id : null,
    siteNo,
    blockNo,
    zone,
    subcategory: String(p.Subcategor ?? '').trim(),
    detailLan: String(p.Detail_Lan ?? p.LAND_USE ?? '').trim(),
    upi: matched ? `DH-${padSite(oid)}` : `P-${padSite(oid)}`,
    building: `B${oid}`,
    entrance: 'E1',
    status,
    issue: issueFor(matched, owner),
    lng: c[0],
    lat: c[1],
    featureIndex: i,
    shapeArea: p.Shape_Area != null ? Number(p.Shape_Area) : null,
    owner,
    fileNo,
    phone,
    matched,
  };
}

export function buildAddresses(
  parcelFC: GeoJSON.FeatureCollection,
  roads: RoadRecord[],
  blocksFC: GeoJSON.FeatureCollection | null = null,
): AddressRecord[] {
  const index = buildRoadIndex(roads);
  const namedIndex = buildRoadIndex(roads.filter((r) => Boolean(r.officialName)));
  const blockIndex = buildBlockIndex(blocksFC);
  const out: AddressRecord[] = [];
  for (let i = 0; i < parcelFC.features.length; i++) {
    const row = addressFromParcel(
      parcelFC.features[i],
      i,
      index,
      namedIndex,
      blockIndex,
    );
    if (row) out.push(row);
  }
  return out;
}

/** Same as buildAddresses, but yields to the UI every `batchSize` parcels. */
export async function buildAddressesAsync(
  parcelFC: GeoJSON.FeatureCollection,
  roads: RoadRecord[],
  blocksFC: GeoJSON.FeatureCollection | null = null,
  opts?: {
    batchSize?: number;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<AddressRecord[]> {
  const batchSize = opts?.batchSize ?? 250;
  const index = buildRoadIndex(roads);
  const namedIndex = buildRoadIndex(roads.filter((r) => Boolean(r.officialName)));
  const blockIndex = buildBlockIndex(blocksFC);
  const total = parcelFC.features.length;
  const out: AddressRecord[] = [];
  for (let i = 0; i < total; i++) {
    const row = addressFromParcel(
      parcelFC.features[i],
      i,
      index,
      namedIndex,
      blockIndex,
    );
    if (row) out.push(row);
    if (i > 0 && i % batchSize === 0) {
      opts?.onProgress?.(i, total);
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  opts?.onProgress?.(total, total);
  return out;
}

/** Display street/road name only — never append site, file, or serial numbers. */
export function streetDisplayName(name: string): string {
  return roadNameOnly(name);
}

/** Street/road name for UI (no site number). */
export function shortStreetAddress(a: AddressRecord): string {
  return streetDisplayName(a.street) || 'Unassigned access';
}

export type CivicServiceId = 'tax' | 'permit' | 'water' | 'waste';

export type CivicServiceLink = {
  id: CivicServiceId;
  connected: boolean;
  /** Short agency / account hint for the UI. */
  ref: string;
};

/** Demo civic links keyed by parcel UPI — always Connected for registry UX. */
export function civicServicesForParcel(upi: string): CivicServiceLink[] {
  const tag = (upi || 'DH').replace(/[^A-Z0-9]/gi, '').slice(-4) || '0000';
  return [
    { id: 'tax', connected: true, ref: `TAX-${tag}` },
    { id: 'permit', connected: true, ref: `BLD-${tag}` },
    { id: 'water', connected: true, ref: `WTR-${tag}` },
    { id: 'waste', connected: true, ref: `WST-${tag}` },
  ];
}

/** @deprecated Prefer civicServicesForParcel — kept for callers expecting a string. */
export function serviceLinkStatus(): string {
  return 'Connected';
}
