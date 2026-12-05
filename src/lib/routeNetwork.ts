import type { RoadRecord } from './addressModel';

/**
 * Government-safe centerline routing (EPSG:20138):
 * - Local topology repair (endpoint welds + T-junction mid-edge snaps)
 * - Long non-local GIS chords banned from primary (they cut blocks)
 * - Local street segments stay routable even when longer (real block faces)
 * - Corridor short-path: reject absurd detours vs crow-fly when a denser path exists
 */
const CLUSTER_M = 5;
const SNAP_MAX_M = 520;
/** Endpoint weld for any near-miss (metres) — digitizing gap only. */
const JUNCTION_LINK_M = 16;
/** Local/Collector endpoint weld — small gaps, not block diagonals. */
const LOCAL_JUNCTION_LINK_M = 28;
/** Snap dangling node onto a nearby mid-edge (T-junction repair). */
const T_JUNCTION_M = 22;
/** Extra reach for degree-1 dead-ends (still short — no block cuts). */
const T_JUNCTION_DANGLING_M = 32;
/** Synthetic welds longer than this must not be used on the primary path. */
const SYNTHETIC_PRIMARY_MAX_M = 18;
const SNAP_CANDIDATES = 16;
const ALT_EDGE_PENALTY = 4.0;
const ALT_MIN_DIFF_RATIO = 0.22;
const ALT_MAX_LENGTH_RATIO = 1.65;

const LONG_EDGE_SOFT_M = 40;
const LONG_EDGE_HARD_M = 70;
/** Ban long non-local chords from primary (block-cutting GIS shortcuts). */
const PRIMARY_BAN_EDGE_M = 55;
/** Local block faces may be longer and still legitimate streets. */
const PRIMARY_BAN_LOCAL_M = 160;
const PRIMARY_BAN_COLLECTOR_M = 110;
/** Prefer access stubs shorter than this (metres) — hug the adjacent centerline. */
const ACCESS_PREF_M = 12;
/** Hard max for parcel→centerline gate — beyond this cuts a block. */
const ACCESS_MAX_M = 22;
/** Never draw access stubs longer than this. */
const ACCESS_DRAW_MAX_M = 12;
/** How many alternate gates to try when the nearest street is disconnected. */
const GATE_CANDIDATES = 6;
/** Reject path if much longer than crow-fly when a tighter candidate exists. */
const CORRIDOR_MAX_RATIO = 3.2;
const CORRIDOR_SOFT_RATIO = 2.0;
/** Walking / urban-drive speeds for presentation ETA. */
const WALK_KMH = 4.5;
const DRIVE_KMH = 22;

export type RoutePoint = { easting: number; northing: number };

export type SnapResult = {
  point: [number, number];
  distM: number;
  roadId: string;
  roadName: string;
  hierarchy: string;
  edgeId: number;
  t: number;
};

export type RoutePath = {
  id: 'primary' | 'alternative';
  coords: [number, number][];
  lengthM: number;
  cost: number;
  roadNames: string[];
  edgeIds: number[];
};

export type RouteResult = {
  /** Exact parcel access points (Adindan metres) — ring face or centroid. */
  fromPoint: [number, number];
  toPoint: [number, number];
  accessA: SnapResult;
  accessB: SnapResult;
  primary: RoutePath;
  alternative: RoutePath | null;
  /** Presentation metrics from the active primary path. */
  distanceM: number;
  walkMin: number;
  driveMin: number;
};

/** Fixed road gate for a parcel: adjacent centerline attachment. */
export type ParcelGate = {
  objectId: number;
  parcelPoint: [number, number];
  gatePoint: [number, number];
  distM: number;
  roadName: string;
  snap: SnapResult;
};

type GraphNode = { id: number; x: number; y: number };

type GraphEdge = {
  id: number;
  a: number;
  b: number;
  length: number;
  baseWeight: number;
  roadId: string;
  roadName: string;
  hierarchy: string;
  synthetic: boolean;
  geomA: [number, number];
  geomB: [number, number];
};

type SegHit = {
  edgeId: number;
  a: [number, number];
  b: [number, number];
  roadId: string;
  roadName: string;
  hierarchy: string;
  length: number;
};

type Link = { to: number; edgeId: number; weight: number; length: number; roadName: string };

export type RouteNetwork = {
  snapToNetwork: (easting: number, northing: number, maxM?: number) => SnapResult | null;
  route: (from: RoutePoint, to: RoutePoint) => RouteResult | null;
  /** On-demand gate for one parcel (adjacent centerline ≤ ACCESS_MAX_M). */
  gateForObject: (
    objectId: number,
    geom: GeoJSON.Geometry | null | undefined,
    centroid: [number, number],
  ) => ParcelGate | null;
  /** Batch assign gates — heavy; prefer gateForObject for Find route. */
  assignParcelGates: (fc: GeoJSON.FeatureCollection) => Map<number, ParcelGate>;
  /** Find-route path: gate → centerlines → gate (no cross-block snaps). */
  routeGates: (from: ParcelGate, to: ParcelGate) => RouteResult | null;
  /** @deprecated Prefer gateForObject + routeGates for Find route. */
  routeParcels: (
    fromGeom: GeoJSON.Geometry | null | undefined,
    toGeom: GeoJSON.Geometry | null | undefined,
    fromCentroid: RoutePoint,
    toCentroid: RoutePoint,
  ) => RouteResult | null;
};

/** Max access stub length drawn on the map (metres). */
export const ROUTE_ACCESS_DRAW_MAX_M = ACCESS_DRAW_MAX_M;

/** Outer ring of a parcel polygon (Adindan metres). */
function outerRing(geom: GeoJSON.Geometry | null | undefined): [number, number][] | null {
  if (!geom) return null;
  if (geom.type === 'Polygon') {
    return (geom.coordinates[0] ?? []) as [number, number][];
  }
  if (geom.type === 'MultiPolygon') {
    return (geom.coordinates[0]?.[0] ?? []) as [number, number][];
  }
  return null;
}

/**
 * Access points on the parcel boundary only (not the centroid).
 * Centroid snaps pull the gate across the block; the street-face ring is the gate.
 */
export function sampleParcelAccessPoints(
  geom: GeoJSON.Geometry | null | undefined,
  centroid: [number, number],
): [number, number][] {
  const ring = outerRing(geom);
  if (!ring || ring.length < 2) return [centroid];

  const out: [number, number][] = [];
  const stepM = 5;
  const maxExtra = 96;
  let extra = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    if (!a || a.length < 2) continue;
    out.push([a[0], a[1]]);
    if (extra >= maxExtra) continue;
    const b = ring[(i + 1) % ring.length];
    if (!b || b.length < 2) continue;
    const len = meters([a[0], a[1]], [b[0], b[1]]);
    const steps = Math.min(12, Math.floor(len / stepM));
    for (let s = 1; s < steps && extra < maxExtra; s++) {
      const t = s / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      extra += 1;
    }
  }
  return out.length ? out : [centroid];
}

function meters(a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return Math.sqrt(dx * dx + dy * dy);
}

function projectOnSegment(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): { point: [number, number]; dist: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-18) return { point: a, dist: meters(p, a), t: 0 };
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const point: [number, number] = [a[0] + dx * t, a[1] + dy * t];
  return { point, dist: meters(p, point), t };
}

function hierarchyFactor(h: string): number {
  // Prefer short local/collector streets over long arterials for parcel demos.
  if (h === 'Local Road') return 0.92;
  if (h === 'Collector Road') return 0.98;
  if (h === 'Sub Arterial Street') return 1.12;
  if (h === 'Principal Arterial Street' || h === 'Express way') return 1.28;
  return 1.05;
}

function chordCostMultiplier(lengthM: number, hierarchy?: string): number {
  // Local block faces are real streets — do not punish them like GIS chords.
  if (hierarchy && isLocal(hierarchy)) {
    if (lengthM <= PRIMARY_BAN_LOCAL_M) return 1;
    return 1 + ((lengthM - PRIMARY_BAN_LOCAL_M) / PRIMARY_BAN_LOCAL_M) * 2;
  }
  if (lengthM <= LONG_EDGE_SOFT_M) return 1;
  if (lengthM <= LONG_EDGE_HARD_M) {
    return 1 + ((lengthM - LONG_EDGE_SOFT_M) / LONG_EDGE_SOFT_M) * 3.2;
  }
  const soft = 1 + ((LONG_EDGE_HARD_M - LONG_EDGE_SOFT_M) / LONG_EDGE_SOFT_M) * 3.2;
  return soft + ((lengthM - LONG_EDGE_HARD_M) / LONG_EDGE_HARD_M) * 10;
}

/** Distance → walk / drive minutes (presentation ETA). */
export function routeTravelMinutes(distanceM: number): { walkMin: number; driveMin: number } {
  const km = Math.max(distanceM, 1) / 1000;
  return {
    walkMin: Math.max(1, Math.round((km / WALK_KMH) * 60)),
    driveMin: Math.max(1, Math.round((km / DRIVE_KMH) * 60)),
  };
}

function isLocal(h: string): boolean {
  return h === 'Local Road';
}

function isLocalish(h: string): boolean {
  return h === 'Local Road' || h === 'Collector Road';
}

function snapRank(distM: number, hierarchy: string, edgeLen: number): number {
  const hierBias = isLocal(hierarchy) ? 0 : isLocalish(hierarchy) ? 2 : 8;
  // Nearest road wins — distance dominates everything else.
  const accessBias = distM * distM * 1.2;
  const soft = distM > ACCESS_PREF_M ? (distM - ACCESS_PREF_M) * 12 : 0;
  const hard = distM > ACCESS_MAX_M ? (distM - ACCESS_MAX_M) * 50 : 0;
  const lenBias = edgeLen <= LONG_EDGE_SOFT_M ? 0 : (edgeLen - LONG_EDGE_SOFT_M) * 0.15;
  return distM * 8 + hierBias + accessBias + soft + hard + lenBias;
}

function clusterKey(x: number, y: number): string {
  return `${Math.round(x / CLUSTER_M)}:${Math.round(y / CLUSTER_M)}`;
}

function roadDisplayName(road: RoadRecord): string {
  const raw = road.officialName || road.name || '';
  const clean = String(raw)
    .replace(/\b\d+[A-Za-z]?\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || String(raw).trim();
}

function pointToSegDist(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): number {
  return projectOnSegment(p, a, b).dist;
}

/** How far the path strays from the From→To corridor (lower is better). */
function corridorPenalty(
  coords: [number, number][],
  from: [number, number],
  to: [number, number],
): number {
  if (coords.length < 2) return 0;
  let sum = 0;
  let n = 0;
  for (let i = 1; i < coords.length - 1; i++) {
    sum += pointToSegDist(coords[i], from, to);
    n += 1;
  }
  return n ? sum / n : 0;
}

class MinHeap {
  private data: { id: number; pri: number }[] = [];

  push(id: number, pri: number) {
    this.data.push({ id, pri });
    this.bubbleUp(this.data.length - 1);
  }

  pop(): { id: number; pri: number } | null {
    if (!this.data.length) return null;
    const top = this.data[0];
    const last = this.data.pop()!;
    if (this.data.length) {
      this.data[0] = last;
      this.sink(0);
    }
    return top;
  }

  get size() {
    return this.data.length;
  }

  private bubbleUp(i: number) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.data[p].pri <= this.data[i].pri) break;
      [this.data[p], this.data[i]] = [this.data[i], this.data[p]];
      i = p;
    }
  }

  private sink(i: number) {
    const n = this.data.length;
    for (;;) {
      let s = i;
      const l = i * 2 + 1;
      const r = l + 1;
      if (l < n && this.data[l].pri < this.data[s].pri) s = l;
      if (r < n && this.data[r].pri < this.data[s].pri) s = r;
      if (s === i) break;
      [this.data[s], this.data[i]] = [this.data[i], this.data[s]];
      i = s;
    }
  }
}

export function buildRouteNetwork(roads: RoadRecord[]): RouteNetwork {
  const nodes: GraphNode[] = [];
  const nodeByKey = new Map<string, number>();
  const edges: GraphEdge[] = [];
  /** Primary graph: no long chords. */
  const adjStrict: Link[][] = [];
  /** Fallback graph: includes long chords if strict has no path. */
  const adjRelaxed: Link[][] = [];
  const segByEdge = new Map<number, SegHit>();
  const localNodes = new Set<number>();
  const cell = 200;
  const buckets = new Map<string, number[]>();

  function ensureNode(x: number, y: number): number {
    const k = clusterKey(x, y);
    const existing = nodeByKey.get(k);
    if (existing != null) return existing;
    const id = nodes.length;
    nodes.push({ id, x, y });
    nodeByKey.set(k, id);
    adjStrict.push([]);
    adjRelaxed.push([]);
    return id;
  }

  function addEdge(
    aId: number,
    bId: number,
    length: number,
    road: RoadRecord,
    aPt: [number, number],
    bPt: [number, number],
    opts?: { indexForSnap?: boolean; synthetic?: boolean },
  ) {
    if (aId === bId || length < 1e-6) return;
    const id = edges.length;
    const hierarchy = road.hierarchy || 'Local Road';
    const name = roadDisplayName(road);
    const synthetic = Boolean(opts?.synthetic);
    // Long synthetic welds cut through parcels — make them expensive last resorts.
    const synthMult = synthetic
      ? length <= SYNTHETIC_PRIMARY_MAX_M
        ? 1.25
        : 12 + length * 0.35
      : 1;
    const weight =
      length *
      hierarchyFactor(hierarchy) *
      chordCostMultiplier(length, hierarchy) *
      synthMult;
    edges.push({
      id,
      a: aId,
      b: bId,
      length,
      baseWeight: weight,
      roadId: road.id,
      roadName: name,
      hierarchy,
      synthetic,
      geomA: aPt,
      geomB: bPt,
    });
    const link: Link = { to: bId, edgeId: id, weight, length, roadName: name };
    const linkRev: Link = { to: aId, edgeId: id, weight, length, roadName: name };
    adjRelaxed[aId].push(link);
    adjRelaxed[bId].push(linkRev);

    // Primary: real streets + tiny welds only. Never route primary across a block on a synthetic.
    const banLimit = synthetic
      ? SYNTHETIC_PRIMARY_MAX_M
      : isLocal(hierarchy)
        ? PRIMARY_BAN_LOCAL_M
        : isLocalish(hierarchy)
          ? PRIMARY_BAN_COLLECTOR_M
          : PRIMARY_BAN_EDGE_M;
    const allowedPrimary = length <= banLimit;
    if (allowedPrimary) {
      adjStrict[aId].push(link);
      adjStrict[bId].push(linkRev);
    }

    if (!synthetic && isLocalish(hierarchy)) {
      localNodes.add(aId);
      localNodes.add(bId);
    }

    // Index long local faces too — parcels often sit beside a single long block edge.
    const snapLenCap = isLocal(hierarchy)
      ? 180
      : isLocalish(hierarchy)
        ? 130
        : 90;
    const allowSnap =
      opts?.indexForSnap !== false && !synthetic && length <= snapLenCap;
    if (!allowSnap) return;

    segByEdge.set(id, {
      edgeId: id,
      a: aPt,
      b: bPt,
      roadId: road.id,
      roadName: name,
      hierarchy,
      length,
    });
    const x0 = Math.floor(Math.min(aPt[0], bPt[0]) / cell);
    const x1 = Math.floor(Math.max(aPt[0], bPt[0]) / cell);
    const y0 = Math.floor(Math.min(aPt[1], bPt[1]) / cell);
    const y1 = Math.floor(Math.max(aPt[1], bPt[1]) / cell);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const k = `${ix}:${iy}`;
        const bucket = buckets.get(k);
        if (bucket) bucket.push(id);
        else buckets.set(k, [id]);
      }
    }
  }

  for (const road of roads) {
    for (const line of road.lines) {
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1] as [number, number];
        const b = line[i] as [number, number];
        addEdge(ensureNode(a[0], a[1]), ensureNode(b[0], b[1]), meters(a, b), road, a, b);
      }
    }
  }

  const synthRoad = (id: string): RoadRecord => ({
    id,
    objectId: -1,
    hierarchy: 'Local Road',
    name: 'Junction',
    officialName: null,
    lines: [],
  });

  // 1) Endpoint welding — close digitizing gaps between nearby nodes.
  {
    const nodeCell = Math.max(LOCAL_JUNCTION_LINK_M, 8);
    const nodeBuckets = new Map<string, number[]>();
    for (const n of nodes) {
      const k = `${Math.floor(n.x / nodeCell)}:${Math.floor(n.y / nodeCell)}`;
      const bucket = nodeBuckets.get(k);
      if (bucket) bucket.push(n.id);
      else nodeBuckets.set(k, [n.id]);
    }
    const linked = new Set<string>();
    for (const n of nodes) {
      const ix0 = Math.floor(n.x / nodeCell);
      const iy0 = Math.floor(n.y / nodeCell);
      for (let ix = ix0 - 1; ix <= ix0 + 1; ix++) {
        for (let iy = iy0 - 1; iy <= iy0 + 1; iy++) {
          const bucket = nodeBuckets.get(`${ix}:${iy}`);
          if (!bucket) continue;
          for (const otherId of bucket) {
            if (otherId <= n.id) continue;
            const o = nodes[otherId];
            const d = meters([n.x, n.y], [o.x, o.y]);
            if (d <= 0) continue;
            const bothLocalish = localNodes.has(n.id) && localNodes.has(otherId);
            const maxD = bothLocalish ? LOCAL_JUNCTION_LINK_M : JUNCTION_LINK_M;
            if (d > maxD) continue;
            const pair = `${n.id}:${otherId}`;
            if (linked.has(pair)) continue;
            linked.add(pair);
            addEdge(
              n.id,
              otherId,
              d,
              synthRoad(`JUNCTION-${n.id}-${otherId}`),
              [n.x, n.y],
              [o.x, o.y],
              { indexForSnap: false, synthetic: true },
            );
          }
        }
      }
    }
  }

  // 2) T-junction repair — connect local stubs onto through streets (closes missing Ts).
  {
    const degree = new Int32Array(nodes.length);
    for (const e of edges) {
      if (e.synthetic) continue;
      if (e.a < degree.length) degree[e.a] += 1;
      if (e.b < degree.length) degree[e.b] += 1;
    }
    const touched = new Set<string>();
    const nodeList = nodes.slice(); // snapshot — ensureNode may grow nodes
    for (const n of nodeList) {
      if (!localNodes.has(n.id)) continue;
      const dangling = (degree[n.id] ?? 0) <= 1;
      const maxT = dangling ? T_JUNCTION_DANGLING_M : T_JUNCTION_M;
      const pad = Math.ceil(maxT / cell) + 1;
      const ix0 = Math.floor(n.x / cell);
      const iy0 = Math.floor(n.y / cell);
      let best: {
        edgeId: number;
        point: [number, number];
        dist: number;
        t: number;
      } | null = null;
      const seenE = new Set<number>();
      for (let ix = ix0 - pad; ix <= ix0 + pad; ix++) {
        for (let iy = iy0 - pad; iy <= iy0 + pad; iy++) {
          const bucket = buckets.get(`${ix}:${iy}`);
          if (!bucket) continue;
          for (const edgeId of bucket) {
            if (seenE.has(edgeId)) continue;
            seenE.add(edgeId);
            const e = edges[edgeId];
            if (!e || e.synthetic) continue;
            if (e.a === n.id || e.b === n.id) continue;
            // Dangling stubs may T onto any through road (e.g. onto Qaranka).
            if (!dangling && !isLocalish(e.hierarchy)) continue;
            const s = segByEdge.get(edgeId);
            if (!s) continue;
            const hit = projectOnSegment([n.x, n.y], s.a, s.b);
            // Mid-edge only (true T), not near existing endpoints.
            if (hit.t < 0.06 || hit.t > 0.94) continue;
            if (hit.dist <= 0 || hit.dist > maxT) continue;
            if (!best || hit.dist < best.dist) {
              best = { edgeId, point: hit.point, dist: hit.dist, t: hit.t };
            }
          }
        }
      }
      if (!best) continue;
      const key = `${n.id}:${best.edgeId}`;
      if (touched.has(key)) continue;
      touched.add(key);
      const e = edges[best.edgeId];
      const jId = ensureNode(best.point[0], best.point[1]);
      if (jId === n.id || jId === e.a || jId === e.b) {
        if (jId !== n.id) {
          addEdge(
            n.id,
            jId,
            best.dist,
            synthRoad(`TJUNCTION-${n.id}-${best.edgeId}`),
            [n.x, n.y],
            best.point,
            { indexForSnap: false, synthetic: true },
          );
        }
        continue;
      }
      addEdge(
        n.id,
        jId,
        best.dist,
        synthRoad(`TJUNCTION-${n.id}-${best.edgeId}`),
        [n.x, n.y],
        best.point,
        { indexForSnap: false, synthetic: true },
      );
      const alongA = meters(best.point, e.geomA);
      const alongB = meters(best.point, e.geomB);
      addEdge(
        jId,
        e.a,
        Math.max(alongA, 0.01),
        synthRoad(`TSPLIT-A-${n.id}-${best.edgeId}`),
        best.point,
        e.geomA,
        { indexForSnap: false, synthetic: true },
      );
      addEdge(
        jId,
        e.b,
        Math.max(alongB, 0.01),
        synthRoad(`TSPLIT-B-${n.id}-${best.edgeId}`),
        best.point,
        e.geomB,
        { indexForSnap: false, synthetic: true },
      );
    }
  }

  function collectSnaps(
    easting: number,
    northing: number,
    maxM = SNAP_MAX_M,
    limit = SNAP_CANDIDATES,
  ): SnapResult[] {
    const p: [number, number] = [easting, northing];
    const pad = Math.ceil(maxM / cell) + 1;
    const ix0 = Math.floor(p[0] / cell);
    const iy0 = Math.floor(p[1] / cell);
    const hits: Array<SnapResult & { rank: number }> = [];
    const seen = new Set<number>();
    for (let ix = ix0 - pad; ix <= ix0 + pad; ix++) {
      for (let iy = iy0 - pad; iy <= iy0 + pad; iy++) {
        const bucket = buckets.get(`${ix}:${iy}`);
        if (!bucket) continue;
        for (const edgeId of bucket) {
          if (seen.has(edgeId)) continue;
          seen.add(edgeId);
          const s = segByEdge.get(edgeId);
          if (!s) continue;
          const hit = projectOnSegment(p, s.a, s.b);
          if (hit.dist > maxM) continue;
          // Never snap across a whole block onto a non-local road.
          if (hit.dist > ACCESS_MAX_M && !isLocal(s.hierarchy)) continue;
          hits.push({
            point: hit.point,
            distM: hit.dist,
            roadId: s.roadId,
            roadName: s.roadName,
            hierarchy: s.hierarchy,
            edgeId,
            t: hit.t,
            rank: snapRank(hit.dist, s.hierarchy, s.length),
          });
        }
      }
    }

    if (!hits.length) return collectSnapsFallback(easting, northing, maxM, limit);

    hits.sort((a, b) => a.rank - b.rank || a.distM - b.distM);

    // Prefer the adjacent centerline; only fall back to longer snaps if needed.
    const short = hits.filter((h) => h.distM <= ACCESS_PREF_M);
    const medium = hits.filter((h) => h.distM <= ACCESS_MAX_M);
    const source = short.length >= 1 ? short : medium.length ? medium : hits;

    const picked: SnapResult[] = [];
    for (const h of source) {
      if (picked.length >= limit) break;
      const tooClose = picked.some(
        (p0) =>
          p0.edgeId === h.edgeId ||
          (p0.roadId === h.roadId && meters(p0.point, h.point) < 8),
      );
      if (tooClose && picked.length > 0) continue;
      picked.push({
        point: h.point,
        distM: h.distM,
        roadId: h.roadId,
        roadName: h.roadName,
        hierarchy: h.hierarchy,
        edgeId: h.edgeId,
        t: h.t,
      });
    }
    return picked;
  }

  function collectSnapsFallback(
    easting: number,
    northing: number,
    maxM: number,
    limit: number,
  ): SnapResult[] {
    const p: [number, number] = [easting, northing];
    const hits: SnapResult[] = [];
    for (const e of edges) {
      if (e.synthetic) continue;
      const lenCap = isLocal(e.hierarchy) ? 200 : isLocalish(e.hierarchy) ? 150 : 120;
      if (e.length > lenCap) continue;
      const hit = projectOnSegment(p, e.geomA, e.geomB);
      if (hit.dist > maxM) continue;
      hits.push({
        point: hit.point,
        distM: hit.dist,
        roadId: e.roadId,
        roadName: e.roadName,
        hierarchy: e.hierarchy,
        edgeId: e.id,
        t: hit.t,
      });
    }
    hits.sort(
      (a, b) =>
        snapRank(a.distM, a.hierarchy, edges[a.edgeId].length) -
        snapRank(b.distM, b.hierarchy, edges[b.edgeId].length),
    );
    return hits.slice(0, limit);
  }

  function snapToNetwork(
    easting: number,
    northing: number,
    maxM = SNAP_MAX_M,
  ): SnapResult | null {
    return collectSnaps(easting, northing, maxM, 1)[0] ?? null;
  }

  function dijkstra(
    start: number,
    goal: number,
    baseAdj: Link[][],
    extraAdj: Link[][],
    penaltyEdges: Set<number> | null,
  ): { nodePath: number[]; edgePath: number[]; cost: number } | null {
    const n = Math.max(baseAdj.length, extraAdj.length);
    const dist = new Float64Array(n);
    dist.fill(Number.POSITIVE_INFINITY);
    const prevNode = new Int32Array(n);
    prevNode.fill(-1);
    const prevEdge = new Int32Array(n);
    prevEdge.fill(-1);
    const heap = new MinHeap();
    dist[start] = 0;
    heap.push(start, 0);

    const relaxAll = (from: number, list: Link[] | undefined) => {
      if (!list) return;
      for (const nb of list) {
        let w = nb.weight;
        if (penaltyEdges && nb.edgeId >= 0 && penaltyEdges.has(nb.edgeId)) {
          w *= ALT_EDGE_PENALTY;
        }
        const nd = dist[from] + w;
        if (nd < dist[nb.to]) {
          dist[nb.to] = nd;
          prevNode[nb.to] = from;
          prevEdge[nb.to] = nb.edgeId;
          heap.push(nb.to, nd);
        }
      }
    };

    while (heap.size) {
      const cur = heap.pop()!;
      if (cur.pri !== dist[cur.id]) continue;
      if (cur.id === goal) break;
      relaxAll(cur.id, baseAdj[cur.id]);
      relaxAll(cur.id, extraAdj[cur.id]);
    }

    if (!Number.isFinite(dist[goal])) return null;

    const nodePath: number[] = [];
    const edgePath: number[] = [];
    let cursor = goal;
    while (cursor !== start) {
      nodePath.push(cursor);
      edgePath.push(prevEdge[cursor]);
      cursor = prevNode[cursor];
      if (cursor < 0) return null;
    }
    nodePath.push(start);
    nodePath.reverse();
    edgePath.reverse();
    return { nodePath, edgePath, cost: dist[goal] };
  }

  function attachSnap(
    snap: SnapResult,
    tempId: number,
    extraAdj: Link[][],
    nextVirtual: { n: number },
  ) {
    const edge = edges[snap.edgeId];
    const seg = segByEdge.get(snap.edgeId);
    const alongA = seg ? meters(snap.point, seg.a) : meters(snap.point, edge.geomA);
    const alongB = seg ? meters(snap.point, seg.b) : meters(snap.point, edge.geomB);
    const factor =
      hierarchyFactor(edge.hierarchy) * chordCostMultiplier(edge.length, edge.hierarchy);

    while (extraAdj.length <= Math.max(tempId, edge.a, edge.b)) extraAdj.push([]);

    const link = (from: number, to: number, length: number) => {
      const edgeId = -(++nextVirtual.n);
      const weight = Math.max(length, 0.01) * factor;
      extraAdj[from].push({ to, edgeId, weight, length, roadName: edge.roadName });
      extraAdj[to].push({ to: from, edgeId, weight, length, roadName: edge.roadName });
    };

    link(tempId, edge.a, alongA);
    link(tempId, edge.b, alongB);
  }

  function endpointGeom(edgeId: number, nodeId: number): [number, number] {
    const e = edges[edgeId];
    const seg = segByEdge.get(edgeId);
    if (seg) {
      if (nodeId === e.a) return seg.a;
      if (nodeId === e.b) return seg.b;
    }
    return [nodes[nodeId].x, nodes[nodeId].y];
  }

  function materialize(
    fromParcel: [number, number],
    toParcel: [number, number],
    snapA: SnapResult,
    snapB: SnapResult,
    startId: number,
    goalId: number,
    nodePath: number[],
    edgePath: number[],
    cost: number,
    id: 'primary' | 'alternative',
  ): RoutePath {
    const coords: [number, number][] = [fromParcel, snapA.point];
    const roadNames: string[] = [];
    const realEdgeIds: number[] = [];
    let lengthM = meters(fromParcel, snapA.point);
    let cursor: [number, number] = snapA.point;
    let maxEdgeLen = 0;
    let synthCutM = 0;

    const pushRoad = (name: string) => {
      if (!name || name === 'Junction') return;
      if (roadNames[roadNames.length - 1] !== name) roadNames.push(name);
    };
    const pushPoint = (pt: [number, number]) => {
      if (meters(cursor, pt) < 0.05) return;
      lengthM += meters(cursor, pt);
      coords.push(pt);
      cursor = pt;
    };
    pushRoad(snapA.roadName);

    for (let i = 0; i < edgePath.length; i++) {
      const eId = edgePath[i];
      const fromNode = nodePath[i];
      const toNode = nodePath[i + 1];

      if (eId < 0) {
        if (fromNode === startId && toNode < nodes.length) {
          pushPoint(endpointGeom(snapA.edgeId, toNode));
          pushRoad(snapA.roadName);
        } else if (toNode === goalId) {
          pushPoint(snapB.point);
          pushRoad(snapB.roadName);
        } else if (fromNode < nodes.length && toNode === startId) {
          pushPoint(snapA.point);
        } else if (toNode < nodes.length) {
          pushPoint([nodes[toNode].x, nodes[toNode].y]);
        }
        continue;
      }

      const e = edges[eId];
      if (e.synthetic) {
        // Straight weld across open ground — count as block-cut risk.
        if (e.length > SYNTHETIC_PRIMARY_MAX_M) synthCutM += e.length;
      } else {
        realEdgeIds.push(eId);
        if (e.length > maxEdgeLen) maxEdgeLen = e.length;
      }
      pushRoad(e.roadName);
      pushPoint(toNode === e.b ? e.geomB : e.geomA);
    }

    if (meters(cursor, snapB.point) > 0.05) pushPoint(snapB.point);
    pushPoint(toParcel);
    pushRoad(snapB.roadName);

    const qualityCost =
      cost +
      (maxEdgeLen > LONG_EDGE_SOFT_M ? (maxEdgeLen - LONG_EDGE_SOFT_M) * 1.5 : 0) +
      synthCutM * 40 +
      corridorPenalty(coords, fromParcel, toParcel) * 0.35;

    return { id, coords, lengthM, cost: qualityCost, roadNames, edgeIds: realEdgeIds };
  }

  function pathsTooSimilar(a: number[], b: number[]): boolean {
    if (!a.length || !b.length) return true;
    const setA = new Set(a);
    let shared = 0;
    for (const id of b) if (setA.has(id)) shared += 1;
    return 1 - shared / Math.max(a.length, b.length) < ALT_MIN_DIFF_RATIO;
  }

  function maxEdgeLength(edgeIds: number[]): number {
    let m = 0;
    for (const id of edgeIds) {
      const e = edges[id];
      if (e && e.length > m) m = e.length;
    }
    return m;
  }

  function pathScore(
    path: RoutePath,
    snapA: SnapResult,
    snapB: SnapResult,
    from: [number, number],
    to: [number, number],
  ): number {
    const crow = Math.max(meters(from, to), 1);
    const ratio = path.lengthM / crow;
    const detourPenalty =
      ratio > CORRIDOR_MAX_RATIO
        ? 200_000 + (ratio - CORRIDOR_MAX_RATIO) * 50_000
        : ratio > CORRIDOR_SOFT_RATIO
          ? (ratio - CORRIDOR_SOFT_RATIO) * path.lengthM * 4
          : ratio > 1.35
            ? (ratio - 1.35) * path.lengthM * 1.2
            : 0;
    const maxE = maxEdgeLength(path.edgeIds);
    const longPenalty =
      maxE > PRIMARY_BAN_LOCAL_M
        ? 40_000 + maxE * 20
        : maxE > LONG_EDGE_HARD_M
          ? (maxE - LONG_EDGE_HARD_M) * 3
          : 0;
    // Crossing a block to reach a far road must lose to hugging the adjacent centerline.
    const accessPenalty =
      snapA.distM * snapA.distM * 2.5 +
      snapB.distM * snapB.distM * 2.5 +
      Math.max(0, snapA.distM - ACCESS_PREF_M) * 80 +
      Math.max(0, snapB.distM - ACCESS_PREF_M) * 80 +
      (snapA.distM > ACCESS_MAX_M ? 200_000 : 0) +
      (snapB.distM > ACCESS_MAX_M ? 200_000 : 0);
    const localBonus =
      (isLocal(snapA.hierarchy) ? 8 : isLocalish(snapA.hierarchy) ? 3 : 0) +
      (isLocal(snapB.hierarchy) ? 8 : isLocalish(snapB.hierarchy) ? 3 : 0);
    const corridor = corridorPenalty(path.coords, from, to) * 1.1;
    // Real metres dominate — presentation needs the short ground path.
    return (
      path.lengthM * 1.55 +
      path.cost * 0.2 +
      detourPenalty +
      longPenalty +
      accessPenalty +
      corridor -
      localBonus
    );
  }

  function routeOnce(
    fromParcel: [number, number],
    toParcel: [number, number],
    snapA: SnapResult,
    snapB: SnapResult,
    penaltyEdges: Set<number> | null,
    allowLongChords: boolean,
  ): RoutePath | null {
    if (snapA.edgeId === snapB.edgeId) {
      const edge = edges[snapA.edgeId];
      if (!allowLongChords && edge.length > PRIMARY_BAN_EDGE_M) return null;
      const lengthM =
        meters(fromParcel, snapA.point) +
        meters(snapA.point, snapB.point) +
        meters(snapB.point, toParcel);
      const cost =
        lengthM *
        hierarchyFactor(edge.hierarchy) *
        chordCostMultiplier(edge.length, edge.hierarchy);
      return {
        id: penaltyEdges ? 'alternative' : 'primary',
        coords: [fromParcel, snapA.point, snapB.point, toParcel],
        lengthM,
        cost,
        roadNames: [snapA.roadName],
        edgeIds: edge.synthetic ? [] : [snapA.edgeId],
      };
    }

    const startId = nodes.length;
    const goalId = nodes.length + 1;
    const extraAdj: Link[][] = [];
    while (extraAdj.length <= goalId) extraAdj.push([]);
    const nextVirtual = { n: 0 };
    attachSnap(snapA, startId, extraAdj, nextVirtual);
    attachSnap(snapB, goalId, extraAdj, nextVirtual);

    const baseAdj = allowLongChords ? adjRelaxed : adjStrict;
    const raw = dijkstra(startId, goalId, baseAdj, extraAdj, penaltyEdges);
    if (!raw) return null;
    return materialize(
      fromParcel,
      toParcel,
      snapA,
      snapB,
      startId,
      goalId,
      raw.nodePath,
      raw.edgePath,
      raw.cost,
      penaltyEdges ? 'alternative' : 'primary',
    );
  }

  function pickBest(
    fromParcel: [number, number],
    toParcel: [number, number],
    snapsA: SnapResult[],
    snapsB: SnapResult[],
    allowLongChords: boolean,
  ): { path: RoutePath; accessA: SnapResult; accessB: SnapResult; score: number } | null {
    const crow = Math.max(meters(fromParcel, toParcel), 1);
    const candidates: {
      path: RoutePath;
      accessA: SnapResult;
      accessB: SnapResult;
      score: number;
    }[] = [];
    for (const snapA of snapsA) {
      for (const snapB of snapsB) {
        const path = routeOnce(fromParcel, toParcel, snapA, snapB, null, allowLongChords);
        if (!path) continue;
        const score = pathScore(path, snapA, snapB, fromParcel, toParcel);
        candidates.push({ path, accessA: snapA, accessB: snapB, score });
      }
    }
    if (!candidates.length) return null;

    // Prefer corridor-short candidates; only keep extreme detours if nothing else works.
    const tight = candidates.filter((c) => c.path.lengthM <= crow * CORRIDOR_MAX_RATIO);
    const pool = tight.length ? tight : candidates;
    pool.sort((a, b) => a.score - b.score || a.path.lengthM - b.path.lengthM);
    return pool[0];
  }

  type AccessHit = {
    access: [number, number];
    snap: SnapResult;
    rank: number;
  };

  function finishRoute(
    fromParcel: [number, number],
    toParcel: [number, number],
    best: {
      path: RoutePath;
      accessA: SnapResult;
      accessB: SnapResult;
      score: number;
    },
  ): RouteResult {
    const primary: RoutePath = { ...best.path, id: 'primary' };
    const usedLong = maxEdgeLength(primary.edgeIds) > PRIMARY_BAN_EDGE_M;
    const altPath = routeOnce(
      fromParcel,
      toParcel,
      best.accessA,
      best.accessB,
      new Set(primary.edgeIds),
      usedLong,
    );
    let alternative: RoutePath | null = null;
    const crow = Math.max(meters(fromParcel, toParcel), 1);
    if (
      altPath &&
      !pathsTooSimilar(primary.edgeIds, altPath.edgeIds) &&
      altPath.lengthM <= primary.lengthM * ALT_MAX_LENGTH_RATIO &&
      altPath.lengthM <= crow * CORRIDOR_MAX_RATIO * 1.15
    ) {
      alternative = { ...altPath, id: 'alternative' };
    }
    const eta = routeTravelMinutes(primary.lengthM);
    return {
      fromPoint: fromParcel,
      toPoint: toParcel,
      accessA: best.accessA,
      accessB: best.accessB,
      primary,
      alternative,
      distanceM: primary.lengthM,
      walkMin: eta.walkMin,
      driveMin: eta.driveMin,
    };
  }

  function route(from: RoutePoint, to: RoutePoint): RouteResult | null {
    const fromParcel: [number, number] = [from.easting, from.northing];
    const toParcel: [number, number] = [to.easting, to.northing];
    const snapsA = collectSnaps(from.easting, from.northing);
    const snapsB = collectSnaps(to.easting, to.northing);
    if (!snapsA.length || !snapsB.length) return null;

    let best = pickBest(fromParcel, toParcel, snapsA, snapsB, false);
    if (!best) best = pickBest(fromParcel, toParcel, snapsA, snapsB, true);
    if (!best) return null;
    return finishRoute(fromParcel, toParcel, best);
  }

  function hitsToGates(objectId: number, hits: AccessHit[]): ParcelGate[] {
    const out: ParcelGate[] = [];
    const seen = new Set<string>();
    for (const h of hits) {
      if (h.snap.distM > ACCESS_MAX_M) continue;
      const key = `${h.snap.edgeId}:${Math.round(h.snap.point[0] / 3)}:${Math.round(h.snap.point[1] / 3)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        objectId,
        parcelPoint: h.access,
        gatePoint: h.snap.point,
        distM: h.snap.distM,
        roadName: h.snap.roadName,
        snap: h.snap,
      });
      if (out.length >= GATE_CANDIDATES) break;
    }
    return out;
  }

  /**
   * Gate = nearest centerline to the parcel **edge** (street face).
   * Never from the centroid — that creates green dashes across the block.
   */
  function gateCandidatesForParcel(
    objectId: number,
    geom: GeoJSON.Geometry | null | undefined,
    centroid: [number, number],
  ): ParcelGate[] {
    const pts = sampleParcelAccessPoints(geom, centroid);
    const hits: AccessHit[] = [];
    for (const p of pts) {
      const snaps = collectSnaps(p[0], p[1], ACCESS_MAX_M, 4);
      for (const snap of snaps) {
        if (snap.distM > ACCESS_MAX_M) continue;
        const edgeLen = edges[snap.edgeId]?.length ?? 40;
        const rank = snapRank(snap.distM, snap.hierarchy, edgeLen);
        hits.push({ access: p, snap, rank });
      }
    }
    // Prefer true street-face gates (very short snap) before anything longer.
    hits.sort((a, b) => a.snap.distM - b.snap.distM || a.rank - b.rank);
    const streetFace = hits.filter((h) => h.snap.distM <= ACCESS_PREF_M);
    return hitsToGates(objectId, streetFace.length ? streetFace : hits);
  }

  /**
   * One preferred road gate per parcel: nearest ring sample → adjacent centerline.
   */
  function gateForParcel(
    objectId: number,
    geom: GeoJSON.Geometry | null | undefined,
    centroid: [number, number],
  ): ParcelGate | null {
    return gateCandidatesForParcel(objectId, geom, centroid)[0] ?? null;
  }

  function assignParcelGates(fc: GeoJSON.FeatureCollection): Map<number, ParcelGate> {
    const out = new Map<number, ParcelGate>();
    for (let i = 0; i < fc.features.length; i++) {
      const f = fc.features[i];
      if (!f) continue;
      const p = (f.properties ?? {}) as Record<string, unknown>;
      const objectId = Number(p.OBJECTID ?? p.OBJECTID_1 ?? p.RECORD_ID ?? i + 1);
      if (!Number.isFinite(objectId)) continue;
      const ring = outerRing(f.geometry);
      let centroid: [number, number] = [0, 0];
      if (ring && ring.length >= 2) {
        let x = 0;
        let y = 0;
        let n = 0;
        const end =
          ring.length > 1 &&
          ring[0][0] === ring[ring.length - 1][0] &&
          ring[0][1] === ring[ring.length - 1][1]
            ? ring.length - 1
            : ring.length;
        for (let j = 0; j < end; j++) {
          x += ring[j][0];
          y += ring[j][1];
          n += 1;
        }
        if (n) centroid = [x / n, y / n];
        else continue;
      } else {
        continue;
      }
      const gate = gateForParcel(objectId, f.geometry, centroid);
      if (gate) out.set(objectId, gate);
    }
    return out;
  }

  /** Try gate pairs; pick the short corridor path (not the long block loop). */
  function routeGateCandidates(fromGates: ParcelGate[], toGates: ParcelGate[]): RouteResult | null {
    if (!fromGates.length || !toGates.length) return null;
    if (fromGates[0].objectId === toGates[0].objectId) return null;

    type Cand = {
      path: RoutePath;
      from: ParcelGate;
      to: ParcelGate;
      score: number;
    };
    const scored: Cand[] = [];

    const tryPairs = (allowLongChords: boolean) => {
      for (const fa of fromGates) {
        for (const tb of toGates) {
          const path = routeOnce(
            fa.parcelPoint,
            tb.parcelPoint,
            fa.snap,
            tb.snap,
            null,
            allowLongChords,
          );
          if (!path) continue;
          const score = pathScore(
            path,
            fa.snap,
            tb.snap,
            fa.parcelPoint,
            tb.parcelPoint,
          );
          scored.push({ path, from: fa, to: tb, score });
        }
      }
    };

    const crow = Math.max(
      meters(fromGates[0].parcelPoint, toGates[0].parcelPoint),
      1,
    );

    // Prefer real centerlines (strict). Only relax if no road path exists.
    tryPairs(false);
    let pool = scored.filter((c) => c.path.lengthM <= crow * CORRIDOR_MAX_RATIO);
    if (!scored.length || !pool.length) {
      tryPairs(true);
      pool = scored.filter((c) => c.path.lengthM <= crow * CORRIDOR_MAX_RATIO);
    }
    if (!scored.length) return null;
    const ranked = (pool.length ? pool : scored).sort(
      (a, b) => a.score - b.score || a.path.lengthM - b.path.lengthM,
    );
    const best = ranked[0];
    return finishRoute(best.from.parcelPoint, best.to.parcelPoint, {
      path: best.path,
      accessA: best.from.snap,
      accessB: best.to.snap,
      score: best.score,
    });
  }

  /** Presentation Find-route: gates → centerlines → gates. */
  function routeGates(from: ParcelGate, to: ParcelGate): RouteResult | null {
    return routeGateCandidates([from], [to]);
  }

  /**
   * Find route: each parcel → its nearest road point, then centerlines between those points.
   */
  function routeParcels(
    fromGeom: GeoJSON.Geometry | null | undefined,
    toGeom: GeoJSON.Geometry | null | undefined,
    fromCentroid: RoutePoint,
    toCentroid: RoutePoint,
  ): RouteResult | null {
    const fromC: [number, number] = [fromCentroid.easting, fromCentroid.northing];
    const toC: [number, number] = [toCentroid.easting, toCentroid.northing];
    const fromGates = gateCandidatesForParcel(-1, fromGeom, fromC);
    const toGates = gateCandidatesForParcel(-2, toGeom, toC);
    if (!fromGates.length || !toGates.length) return null;

    // Primary: nearest road at From × nearest road at To.
    const nearestOnly = routeGateCandidates(fromGates.slice(0, 1), toGates.slice(0, 1));
    if (nearestOnly) return nearestOnly;

    // Fallback: other nearby road faces only if nearest pair has no graph path.
    return routeGateCandidates(fromGates, toGates);
  }

  return {
    snapToNetwork,
    route,
    gateForObject: gateForParcel,
    assignParcelGates,
    routeGates,
    routeParcels,
  };
}

export function routeOverlayFC(
  result: RouteResult,
  active: 'primary' | 'alternative',
): GeoJSON.FeatureCollection {
  const path = active === 'alternative' && result.alternative ? result.alternative : result.primary;
  const features: GeoJSON.Feature[] = [];
  const coords = path.coords;

  // No parcel→road dashed stubs on the map — they read as cutting the block.
  // Blue line is centerlines only; green/red markers mark the parcels.

  const networkOnly = (c: [number, number][]): [number, number][] => {
    if (c.length < 4) return c;
    return c.slice(1, -1) as [number, number][];
  };

  if (result.alternative && active === 'primary') {
    const altNet = networkOnly(result.alternative.coords as [number, number][]);
    features.push({
      type: 'Feature',
      properties: { role: 'alternative' },
      geometry: {
        type: 'LineString',
        coordinates: altNet.length >= 2 ? altNet : result.alternative.coords,
      },
    });
  }
  if (active === 'alternative') {
    const primNet = networkOnly(result.primary.coords as [number, number][]);
    features.push({
      type: 'Feature',
      properties: { role: 'primary-ghost' },
      geometry: {
        type: 'LineString',
        coordinates: primNet.length >= 2 ? primNet : result.primary.coords,
      },
    });
  }

  const networkCoords = networkOnly(coords as [number, number][]);
  features.push({
    type: 'Feature',
    properties: { role: active === 'alternative' ? 'alternative-active' : 'primary' },
    geometry: {
      type: 'LineString',
      coordinates: networkCoords.length >= 2 ? networkCoords : path.coords,
    },
  });

  return { type: 'FeatureCollection', features };
}
