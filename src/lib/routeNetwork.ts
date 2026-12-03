import type { RoadRecord } from './addressModel';

/**
 * Government-safe centerline routing (EPSG:20138):
 * - Primary path refuses long GIS chords that cut blocks
 * - Local junction welding closes small digitizing gaps on Local roads
 * - Parcel snap prefers short Local/Collector access (no long cross-block stubs)
 */
const CLUSTER_M = 5;
const SNAP_MAX_M = 380;
/** Tiny weld for any near-miss endpoints. */
const JUNCTION_LINK_M = 8;
/** Extra weld for Local Road endpoints only (still sub-block). */
const LOCAL_JUNCTION_LINK_M = 14;
const SNAP_CANDIDATES = 10;
const ALT_EDGE_PENALTY = 4.0;
const ALT_MIN_DIFF_RATIO = 0.22;
const ALT_MAX_LENGTH_RATIO = 1.65;

const LONG_EDGE_SOFT_M = 40;
const LONG_EDGE_HARD_M = 65;
/** Hard ban from primary routing — these chords cross parcels on ortho. */
const PRIMARY_BAN_EDGE_M = 65;
/** Do not snap parcels onto edges longer than this. */
const SNAP_MAX_EDGE_M = 55;
/** Prefer access stubs shorter than this (metres). */
const ACCESS_PREF_M = 45;
/** Reject snap if access longer than this when shorter Local options exist. */
const ACCESS_MAX_M = 75;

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
  accessA: SnapResult;
  accessB: SnapResult;
  primary: RoutePath;
  alternative: RoutePath | null;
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
};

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
  if (h === 'Local Road') return 1.0;
  if (h === 'Collector Road') return 1.04;
  if (h === 'Sub Arterial Street') return 1.1;
  if (h === 'Principal Arterial Street' || h === 'Express way') return 1.15;
  return 1.06;
}

function chordCostMultiplier(lengthM: number): number {
  if (lengthM <= LONG_EDGE_SOFT_M) return 1;
  if (lengthM <= LONG_EDGE_HARD_M) {
    return 1 + ((lengthM - LONG_EDGE_SOFT_M) / LONG_EDGE_SOFT_M) * 2.2;
  }
  const soft = 1 + ((LONG_EDGE_HARD_M - LONG_EDGE_SOFT_M) / LONG_EDGE_SOFT_M) * 2.2;
  return soft + ((lengthM - LONG_EDGE_HARD_M) / LONG_EDGE_HARD_M) * 6;
}

function isLocal(h: string): boolean {
  return h === 'Local Road';
}

function isLocalish(h: string): boolean {
  return h === 'Local Road' || h === 'Collector Road';
}

function snapRank(distM: number, hierarchy: string, edgeLen: number): number {
  const hierBias = isLocal(hierarchy) ? 0 : isLocalish(hierarchy) ? 3 : 16;
  const accessBias = distM > ACCESS_PREF_M ? (distM - ACCESS_PREF_M) * 1.4 : 0;
  const lenBias = edgeLen <= LONG_EDGE_SOFT_M ? 0 : (edgeLen - LONG_EDGE_SOFT_M) * 0.55;
  return distM + hierBias + accessBias + lenBias;
}

function clusterKey(x: number, y: number): string {
  return `${Math.round(x / CLUSTER_M)}:${Math.round(y / CLUSTER_M)}`;
}

function roadDisplayName(road: RoadRecord): string {
  return road.officialName || road.name;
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
    const weight =
      length *
      hierarchyFactor(hierarchy) *
      chordCostMultiplier(length) *
      (synthetic ? 1.4 : 1);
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

    // Primary routing never walks chords that cut blocks.
    const allowedPrimary = synthetic || length <= PRIMARY_BAN_EDGE_M;
    if (allowedPrimary) {
      adjStrict[aId].push(link);
      adjStrict[bId].push(linkRev);
    }

    if (!synthetic && isLocal(hierarchy)) {
      localNodes.add(aId);
      localNodes.add(bId);
    }

    const allowSnap =
      opts?.indexForSnap !== false && !synthetic && length <= SNAP_MAX_EDGE_M;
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

  // Junction welding: always ≤8 m; Local↔Local up to 14 m.
  {
    const nodeCell = Math.max(LOCAL_JUNCTION_LINK_M, 5);
    const nodeBuckets = new Map<string, number[]>();
    for (const n of nodes) {
      const k = `${Math.floor(n.x / nodeCell)}:${Math.floor(n.y / nodeCell)}`;
      const bucket = nodeBuckets.get(k);
      if (bucket) bucket.push(n.id);
      else nodeBuckets.set(k, [n.id]);
    }
    const linked = new Set<string>();
    const synthRoad = (id: string): RoadRecord => ({
      id,
      objectId: -1,
      hierarchy: 'Local Road',
      name: 'Junction',
      officialName: null,
      lines: [],
    });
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
            const bothLocal = localNodes.has(n.id) && localNodes.has(otherId);
            const maxD = bothLocal ? LOCAL_JUNCTION_LINK_M : JUNCTION_LINK_M;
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

    // Prefer short access; keep a mix of Local snaps.
    const short = hits.filter((h) => h.distM <= ACCESS_PREF_M);
    const pool = short.length >= 2 ? short : hits.filter((h) => h.distM <= ACCESS_MAX_M);
    const source = pool.length ? pool : hits;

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
      if (e.synthetic || e.length > SNAP_MAX_EDGE_M * 1.5) continue;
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
    const factor = hierarchyFactor(edge.hierarchy) * chordCostMultiplier(edge.length);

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
      if (!e.synthetic) {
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
    const maxE = maxEdgeLength(path.edgeIds);
    const longPenalty = maxE > PRIMARY_BAN_EDGE_M ? 50_000 + maxE * 20 : maxE > LONG_EDGE_SOFT_M ? (maxE - LONG_EDGE_SOFT_M) * 2 : 0;
    const accessPenalty =
      Math.max(0, snapA.distM - ACCESS_PREF_M) * 3 +
      Math.max(0, snapB.distM - ACCESS_PREF_M) * 3;
    const densityBonus = Math.min(path.edgeIds.length, 50) * 0.4;
    const localBonus =
      (isLocal(snapA.hierarchy) ? 4 : 0) + (isLocal(snapB.hierarchy) ? 4 : 0);
    const corridor = corridorPenalty(path.coords, from, to) * 0.5;
    return path.cost + longPenalty + accessPenalty + corridor - densityBonus - localBonus;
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
        lengthM * hierarchyFactor(edge.hierarchy) * chordCostMultiplier(edge.length);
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
    let best: { path: RoutePath; accessA: SnapResult; accessB: SnapResult; score: number } | null =
      null;
    for (const snapA of snapsA) {
      for (const snapB of snapsB) {
        const path = routeOnce(fromParcel, toParcel, snapA, snapB, null, allowLongChords);
        if (!path) continue;
        const score = pathScore(path, snapA, snapB, fromParcel, toParcel);
        if (!best || score < best.score - 0.2) {
          best = { path, accessA: snapA, accessB: snapB, score };
        }
      }
    }
    return best;
  }

  function route(from: RoutePoint, to: RoutePoint): RouteResult | null {
    const fromParcel: [number, number] = [from.easting, from.northing];
    const toParcel: [number, number] = [to.easting, to.northing];
    const snapsA = collectSnaps(from.easting, from.northing);
    const snapsB = collectSnaps(to.easting, to.northing);
    if (!snapsA.length || !snapsB.length) return null;

    // 1) Prefer path with no long chords (no block-cutting segments).
    let best = pickBest(fromParcel, toParcel, snapsA, snapsB, false);
    // 2) Only if disconnected without them, allow long chords as last resort.
    if (!best) best = pickBest(fromParcel, toParcel, snapsA, snapsB, true);
    if (!best) return null;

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
    if (
      altPath &&
      !pathsTooSimilar(primary.edgeIds, altPath.edgeIds) &&
      altPath.lengthM <= primary.lengthM * ALT_MAX_LENGTH_RATIO
    ) {
      alternative = { ...altPath, id: 'alternative' };
    }

    return {
      accessA: best.accessA,
      accessB: best.accessB,
      primary,
      alternative,
    };
  }

  return { snapToNetwork, route };
}

export function routeOverlayFC(
  result: RouteResult,
  active: 'primary' | 'alternative',
): GeoJSON.FeatureCollection {
  const path = active === 'alternative' && result.alternative ? result.alternative : result.primary;
  const features: GeoJSON.Feature[] = [];
  const coords = path.coords;

  if (coords.length >= 2) {
    features.push({
      type: 'Feature',
      properties: { role: 'access' },
      geometry: { type: 'LineString', coordinates: [coords[0], coords[1]] },
    });
    features.push({
      type: 'Feature',
      properties: { role: 'access' },
      geometry: {
        type: 'LineString',
        coordinates: [coords[coords.length - 2], coords[coords.length - 1]],
      },
    });
  }

  if (result.alternative && active === 'primary') {
    features.push({
      type: 'Feature',
      properties: { role: 'alternative' },
      geometry: { type: 'LineString', coordinates: result.alternative.coords },
    });
  }
  if (active === 'alternative') {
    features.push({
      type: 'Feature',
      properties: { role: 'primary-ghost' },
      geometry: { type: 'LineString', coordinates: result.primary.coords },
    });
  }

  const networkCoords =
    coords.length >= 4 ? coords.slice(1, -1) : coords.length >= 2 ? coords.slice(1, -1) : coords;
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
