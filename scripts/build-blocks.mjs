/**
 * Build urban blocks by polygonizing the centerline road network (Adindan metres).
 * Output: public/blocks.geojson.gz
 *
 * 1) Clip centerlines to Dudahiddi parcel extent
 * 2) Fully node the planar graph (crossings + near T-junctions)
 * 3) polygonize faces → BLOCK_NO
 * 4) QA: parcel centroids → block membership
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { gzipSync, gunzipSync } from 'zlib';
import { featureCollection, lineString, point } from '@turf/helpers';
import polygonize from '@turf/polygonize';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const centerlinePath = path.join(root, 'public', 'centerline.geojson.gz');
const matchedPath = path.join(root, 'public', 'dudahid_matched.geojson.gz');
const outPath = path.join(root, 'public', 'blocks.geojson.gz');

const SNAP_M = 3.5; // node / T-junction snap (metres)
const MIN_EDGE_M = 0.4;
const MIN_BLOCK_M2 = 350;
const MAX_BLOCK_M2 = 180_000;
const BBOX_PAD_M = 250;
const CELL = 40; // spatial hash cell size (m)

function loadGzJson(p) {
  return JSON.parse(gunzipSync(fs.readFileSync(p)).toString('utf8'));
}

function parseCoord(c) {
  return [Number(c[0]), Number(c[1])];
}

function dist(a, b) {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
}

function snapKey(e, n, tol = SNAP_M) {
  return `${Math.round(e / tol) * tol},${Math.round(n / tol) * tol}`;
}

function featureBBox(fc) {
  let minE = Infinity;
  let minN = Infinity;
  let maxE = -Infinity;
  let maxN = -Infinity;
  const visit = (coords) => {
    if (!Array.isArray(coords) || !coords.length) return;
    if (typeof coords[0] === 'number') {
      minE = Math.min(minE, coords[0]);
      maxE = Math.max(maxE, coords[0]);
      minN = Math.min(minN, coords[1]);
      maxN = Math.max(maxN, coords[1]);
      return;
    }
    for (const c of coords) visit(c);
  };
  for (const f of fc.features) {
    if (f.geometry) visit(f.geometry.coordinates);
  }
  return { minE, minN, maxE, maxN };
}

function segIntersectsBBox(a, b, bb) {
  const minX = Math.min(a[0], b[0]);
  const maxX = Math.max(a[0], b[0]);
  const minY = Math.min(a[1], b[1]);
  const maxY = Math.max(a[1], b[1]);
  return !(maxX < bb.minE || minX > bb.maxE || maxY < bb.minN || minY > bb.maxN);
}

/** Proper segment–segment intersection (excluding shared endpoints). */
function segmentIntersection(a, b, c, d) {
  const ax = a[0];
  const ay = a[1];
  const bx = b[0];
  const by = b[1];
  const cx = c[0];
  const cy = c[1];
  const dx = d[0];
  const dy = d[1];
  const den = (ax - bx) * (cy - dy) - (ay - by) * (cx - dx);
  if (Math.abs(den) < 1e-12) return null; // parallel / collinear
  const t = ((ax - cx) * (cy - dy) - (ay - cy) * (cx - dx)) / den;
  const u = -((ax - bx) * (ay - cy) - (ay - by) * (ax - cx)) / den;
  if (t < 1e-6 || t > 1 - 1e-6 || u < 1e-6 || u > 1 - 1e-6) return null;
  return [ax + t * (bx - ax), ay + t * (by - ay)];
}

function projectOnSeg(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-18) return { point: a, t: 0, dist: dist(p, a) };
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const q = [a[0] + t * dx, a[1] + t * dy];
  return { point: q, t, dist: dist(p, q) };
}

function extractParts(fc, clip) {
  const parts = [];
  for (const f of fc.features) {
    const g = f.geometry;
    if (!g) continue;
    const raw =
      g.type === 'LineString'
        ? [g.coordinates]
        : g.type === 'MultiLineString'
          ? g.coordinates
          : [];
    for (const part of raw) {
      if (!part || part.length < 2) continue;
      const coords = part.map(parseCoord);
      // keep any segment that touches clip bbox
      let keep = false;
      for (let i = 1; i < coords.length; i++) {
        if (segIntersectsBBox(coords[i - 1], coords[i], clip)) {
          keep = true;
          break;
        }
      }
      if (keep) parts.push(coords);
    }
  }
  return parts;
}

function buildSegments(parts) {
  const segs = [];
  for (const part of parts) {
    for (let i = 1; i < part.length; i++) {
      const a = part[i - 1];
      const b = part[i];
      if (dist(a, b) < MIN_EDGE_M) continue;
      segs.push({ a: [...a], b: [...b], cuts: [] });
    }
  }
  return segs;
}

function hashSegs(segs) {
  const buckets = new Map();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const x0 = Math.floor(Math.min(s.a[0], s.b[0]) / CELL);
    const x1 = Math.floor(Math.max(s.a[0], s.b[0]) / CELL);
    const y0 = Math.floor(Math.min(s.a[1], s.b[1]) / CELL);
    const y1 = Math.floor(Math.max(s.a[1], s.b[1]) / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const k = `${x}:${y}`;
        const arr = buckets.get(k);
        if (arr) arr.push(i);
        else buckets.set(k, [i]);
      }
    }
  }
  return buckets;
}

function addCut(seg, pt) {
  // skip near endpoints
  if (dist(pt, seg.a) < MIN_EDGE_M || dist(pt, seg.b) < MIN_EDGE_M) return;
  for (const c of seg.cuts) {
    if (dist(c, pt) < MIN_EDGE_M * 0.5) return;
  }
  seg.cuts.push(pt);
}

function nodeCrossings(segs) {
  const buckets = hashSegs(segs);
  const seen = new Set();
  let crossings = 0;
  for (const ids of buckets.values()) {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const ia = ids[i];
        const ib = ids[j];
        const key = ia < ib ? `${ia}:${ib}` : `${ib}:${ia}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const A = segs[ia];
        const B = segs[ib];
        const hit = segmentIntersection(A.a, A.b, B.a, B.b);
        if (!hit) continue;
        addCut(A, hit);
        addCut(B, hit);
        crossings++;
      }
    }
  }
  return crossings;
}

/** Snap dangling endpoints onto nearby segment interiors (T-junctions). */
function closeTJunctions(segs) {
  const buckets = hashSegs(segs);
  let closed = 0;
  for (let i = 0; i < segs.length; i++) {
    const ends = [segs[i].a, segs[i].b];
    for (const end of ends) {
      const cx = Math.floor(end[0] / CELL);
      const cy = Math.floor(end[1] / CELL);
      let best = null;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const ids = buckets.get(`${cx + dx}:${cy + dy}`);
          if (!ids) continue;
          for (const j of ids) {
            if (j === i) continue;
            const s = segs[j];
            const proj = projectOnSeg(end, s.a, s.b);
            if (proj.t < 0.02 || proj.t > 0.98) continue;
            if (proj.dist > SNAP_M) continue;
            if (!best || proj.dist < best.dist) {
              best = { seg: s, point: proj.point, dist: proj.dist };
            }
          }
        }
      }
      if (best) {
        end[0] = best.point[0];
        end[1] = best.point[1];
        addCut(best.seg, best.point);
        closed++;
      }
    }
  }
  return closed;
}

function splitSegs(segs) {
  const nodeMap = new Map();
  function canon(pt) {
    const k = snapKey(pt[0], pt[1]);
    if (!nodeMap.has(k)) {
      nodeMap.set(k, [Number(k.split(',')[0]), Number(k.split(',')[1])]);
    }
    return nodeMap.get(k);
  }

  const lines = [];
  for (const s of segs) {
    const pts = [s.a, ...s.cuts, s.b];
    // order cuts along segment by projection parameter
    const ordered = pts
      .map((p) => {
        const dx = s.b[0] - s.a[0];
        const dy = s.b[1] - s.a[1];
        const len2 = dx * dx + dy * dy || 1;
        const t = ((p[0] - s.a[0]) * dx + (p[1] - s.a[1]) * dy) / len2;
        return { p, t };
      })
      .sort((u, v) => u.t - v.t);

    const unique = [];
    for (const { p } of ordered) {
      const c = canon(p);
      const prev = unique[unique.length - 1];
      if (!prev || prev[0] !== c[0] || prev[1] !== c[1]) unique.push(c);
    }
    for (let i = 1; i < unique.length; i++) {
      if (dist(unique[i - 1], unique[i]) >= MIN_EDGE_M) {
        lines.push([unique[i - 1], unique[i]]);
      }
    }
  }
  return lines;
}

function planarAreaM2(coords) {
  let a = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    a += coords[i][0] * coords[i + 1][1] - coords[i + 1][0] * coords[i][1];
  }
  return Math.abs(a) / 2;
}

function centroidOfRing(ring) {
  let sx = 0;
  let sy = 0;
  let n = 0;
  const end =
    ring.length > 1 &&
    ring[0][0] === ring[ring.length - 1][0] &&
    ring[0][1] === ring[ring.length - 1][1]
      ? ring.length - 1
      : ring.length;
  for (let i = 0; i < end; i++) {
    sx += ring[i][0];
    sy += ring[i][1];
    n += 1;
  }
  return n ? [sx / n, sy / n] : null;
}

function parcelCentroid(f) {
  const g = f.geometry;
  if (!g) return null;
  const ring =
    g.type === 'Polygon'
      ? g.coordinates[0]
      : g.type === 'MultiPolygon'
        ? g.coordinates[0][0]
        : null;
  if (!ring) return null;
  return centroidOfRing(ring);
}

console.log('Loading parcels (clip extent)…');
const matched = loadGzJson(matchedPath);
const pb = featureBBox(matched);
const clip = {
  minE: pb.minE - BBOX_PAD_M,
  minN: pb.minN - BBOX_PAD_M,
  maxE: pb.maxE + BBOX_PAD_M,
  maxN: pb.maxN + BBOX_PAD_M,
};
console.log(
  `Clip bbox: E ${clip.minE.toFixed(0)}–${clip.maxE.toFixed(0)}, N ${clip.minN.toFixed(0)}–${clip.maxN.toFixed(0)}`,
);

console.log('Loading + clipping centerline…');
const roads = loadGzJson(centerlinePath);
const parts = extractParts(roads, clip);
console.log(`Line parts in clip: ${parts.length}`);

let segs = buildSegments(parts);
console.log(`Initial segments: ${segs.length}`);

const crossings = nodeCrossings(segs);
console.log(`Crossings inserted: ${crossings}`);

const closed = closeTJunctions(segs);
console.log(`T-junction snaps: ${closed}`);

// Re-run crossings once after T snaps moved endpoints / added cuts
const crossings2 = nodeCrossings(segs);
console.log(`Extra crossings after T-snap: ${crossings2}`);

const lines = splitSegs(segs);
console.log(`Noded atomic edges: ${lines.length}`);

const lineFc = featureCollection(lines.map((coords, i) => lineString(coords, { id: i })));

console.log('Polygonizing road network faces…');
let polyFc;
try {
  polyFc = polygonize(lineFc);
} catch (e) {
  console.error('polygonize failed', e);
  process.exit(1);
}
console.log(`Raw faces: ${polyFc.features.length}`);

const blocks = [];
for (const f of polyFc.features) {
  if (!f.geometry || f.geometry.type !== 'Polygon') continue;
  const ring = f.geometry.coordinates[0];
  if (!ring || ring.length < 4) continue;
  const a = planarAreaM2(ring);
  if (a < MIN_BLOCK_M2 || a > MAX_BLOCK_M2) continue;
  const c = centroidOfRing(ring);
  if (!c) continue;
  // Prefer faces that overlap parcel extent
  if (c[0] < pb.minE - 50 || c[0] > pb.maxE + 50 || c[1] < pb.minN - 50 || c[1] > pb.maxN + 50) {
    continue;
  }
  blocks.push({
    type: 'Feature',
    properties: {
      BLOCK_ID: 0,
      Shape_Area: Math.round(a * 10) / 10,
      CENTROID_E: c[0],
      CENTROID_N: c[1],
    },
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  });
}

blocks.sort((A, B) => {
  const dy = A.properties.CENTROID_N - B.properties.CENTROID_N;
  if (Math.abs(dy) > 1) return dy;
  return A.properties.CENTROID_E - B.properties.CENTROID_E;
});

blocks.forEach((b, i) => {
  const id = i + 1;
  b.properties.BLOCK_ID = id;
  b.properties.BLOCK_NO = `B-${String(id).padStart(4, '0')}`;
  b.properties.OBJECTID = id;
});

console.log(`Kept blocks: ${blocks.length} (area ${MIN_BLOCK_M2}–${MAX_BLOCK_M2} m²)`);

// Spatial index for block join
const blockBuckets = new Map();
const BLOCK_CELL = 200;
for (let i = 0; i < blocks.length; i++) {
  const ring = blocks[i].geometry.coordinates[0];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of ring) {
    minX = Math.min(minX, c[0]);
    maxX = Math.max(maxX, c[0]);
    minY = Math.min(minY, c[1]);
    maxY = Math.max(maxY, c[1]);
  }
  const x0 = Math.floor(minX / BLOCK_CELL);
  const x1 = Math.floor(maxX / BLOCK_CELL);
  const y0 = Math.floor(minY / BLOCK_CELL);
  const y1 = Math.floor(maxY / BLOCK_CELL);
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const k = `${x}:${y}`;
      const arr = blockBuckets.get(k);
      if (arr) arr.push(i);
      else blockBuckets.set(k, [i]);
    }
  }
}

let hit = 0;
let miss = 0;
const counts = new Map();
for (const f of matched.features) {
  const c = parcelCentroid(f);
  if (!c) continue;
  const pt = point(c);
  const cx = Math.floor(c[0] / BLOCK_CELL);
  const cy = Math.floor(c[1] / BLOCK_CELL);
  let found = null;
  outer: for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const ids = blockBuckets.get(`${cx + dx}:${cy + dy}`);
      if (!ids) continue;
      for (const id of ids) {
        if (booleanPointInPolygon(pt, blocks[id])) {
          found = blocks[id].properties.BLOCK_NO;
          break outer;
        }
      }
    }
  }
  if (found) {
    hit++;
    counts.set(found, (counts.get(found) || 0) + 1);
  } else miss++;
}
console.log(`Parcel centroid join QA: in-block=${hit} outside=${miss}`);
const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
console.log('Top blocks by parcel count:', top.map(([k, v]) => `${k}:${v}`).join(', ') || '(none)');

const out = {
  type: 'FeatureCollection',
  name: 'jigjiga_road_blocks',
  crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::20138' } },
  features: blocks,
};

const gz = gzipSync(Buffer.from(JSON.stringify(out)), { level: 9 });
fs.writeFileSync(outPath, gz);
console.log(`Wrote ${outPath} (${(gz.length / 1024).toFixed(1)} KB)`);
