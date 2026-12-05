import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import type { V2 } from '../../lib/footprint';

/**
 * Professional schematic G-0 house (civil / architectural massing).
 * Uses the parcel’s oriented bounding box — never raw polygon extrusion —
 * so walls stay vertical and the hip roof seats cleanly (Dudahiddi typology).
 */

export const HOUSE = {
  wall: 0xf4efe6,
  wallShade: 0xe2d8c8,
  plinth: 0xa89880,
  fascia: 0x7a654e,
  roof: 0xb4532f,
  roofDark: 0x8f3f24,
  roofEdge: 0x5c2c1a,
  opening: 0x2c3340,
  glass: 0x9eb6c9,
  sand: 0xd6c7a8,
  sandRing: 0xc4b28e,
  selectRim: 0xc9a227,
  parcelTint: 0xc4b9a5,
};

const WALL_H = 2.75;
const PLINTH_H = 0.32;
const ROOF_H = 1.45;
const OVERHANG = 0.5;
const FLOOR_GAP = 0.12;

export function wallHeight(): number {
  return WALL_H;
}

export function roofPeakHeight(): number {
  return PLINTH_H + WALL_H + ROOF_H;
}

export function floorStackHeight(floors: number): number {
  return PLINTH_H + floors * WALL_H + (floors - 1) * FLOOR_GAP + ROOF_H;
}

function centroid(ring: V2[]): V2 {
  let sx = 0;
  let sy = 0;
  for (const [x, y] of ring) {
    sx += x;
    sy += y;
  }
  const n = Math.max(1, ring.length);
  return [sx / n, sy / n];
}

export type Obb = {
  cx: number;
  cz: number;
  halfW: number;
  halfD: number;
  angle: number;
};

/** Oriented bbox in Three space (X east, Z = −north). */
export function orientedBounds(ring: V2[]): Obb {
  const [cx, cy] = centroid(ring);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [x, y] of ring) {
    const dx = x - cx;
    const dy = y - cy;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const [x, y] of ring) {
    const dx = x - cx;
    const dy = y - cy;
    const u = dx * c + dy * s;
    const v = -dx * s + dy * c;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return {
    cx,
    cz: -cy,
    halfW: Math.max(2.2, (maxU - minU) / 2),
    halfD: Math.max(2.2, (maxV - minV) / 2),
    angle,
  };
}

/** Solid hip roof (convex hull of eaves + ridge) — true 3D volume, not a flat sheet. */
function solidHipRoof(bodyW: number, bodyD: number, roofH: number, overhang: number): THREE.Mesh {
  let hw = bodyW / 2 + overhang;
  let hd = bodyD / 2 + overhang;
  let rotY = 0;
  if (hd > hw) {
    const t = hw;
    hw = hd;
    hd = t;
    rotY = Math.PI / 2;
  }
  const ridgeHalf = Math.max(0.25, hw - hd);

  const pts = [
    new THREE.Vector3(-hw, 0, hd),
    new THREE.Vector3(hw, 0, hd),
    new THREE.Vector3(hw, 0, -hd),
    new THREE.Vector3(-hw, 0, -hd),
    new THREE.Vector3(-ridgeHalf, roofH, 0),
    new THREE.Vector3(ridgeHalf, roofH, 0),
  ];
  const geo = new ConvexGeometry(pts);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: HOUSE.roof,
      roughness: 0.74,
      metalness: 0.08,
      flatShading: true,
    }),
  );
  mesh.rotation.y = rotY;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function addOpening(
  parent: THREE.Group,
  w: number,
  h: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  rotY: number,
  glass = false,
) {
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.08, h + 0.08, depth * 0.35),
    new THREE.MeshStandardMaterial({ color: HOUSE.fascia, roughness: 0.85, metalness: 0.05 }),
  );
  frame.position.set(x, y, z);
  frame.rotation.y = rotY;
  frame.castShadow = true;
  parent.add(frame);

  const pane = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, depth),
    new THREE.MeshStandardMaterial({
      color: glass ? HOUSE.glass : HOUSE.opening,
      roughness: glass ? 0.25 : 0.9,
      metalness: glass ? 0.35 : 0.05,
    }),
  );
  pane.position.set(x, y, z);
  pane.rotation.y = rotY;
  parent.add(pane);
}

export type HouseModel = {
  root: THREE.Group;
  wallMesh: THREE.Mesh;
  wallMat: THREE.MeshStandardMaterial;
  outline: THREE.LineSegments;
  /** Front label anchor in local house space. */
  labelAt: THREE.Vector3;
  extent: number;
};

/**
 * Clean rectangular G-0 house aligned to the parcel OBB.
 * Walls are BoxGeometry (always vertical). Hip roof is a solid convex volume.
 */
export function createHouseModel(ring: V2[]): HouseModel | null {
  if (ring.length < 3) return null;

  const obb = orientedBounds(ring);
  // Building body slightly inside the parcel OBB so eaves overhang reads clearly.
  let bodyW = THREE.MathUtils.clamp(obb.halfW * 2 * 0.88, 5.5, 16);
  let bodyD = THREE.MathUtils.clamp(obb.halfD * 2 * 0.88, 5.5, 14);
  // Prefer a readable residential aspect (not a needle).
  if (bodyW / bodyD > 2.4) bodyW = bodyD * 2.2;
  if (bodyD / bodyW > 2.4) bodyD = bodyW * 2.2;

  const root = new THREE.Group();
  root.position.set(obb.cx, 0, obb.cz);
  root.rotation.y = -obb.angle;

  // Faint parcel pad under the house (site context)
  const pad = new THREE.Mesh(
    new THREE.PlaneGeometry(obb.halfW * 2.15, obb.halfD * 2.15),
    new THREE.MeshStandardMaterial({
      color: HOUSE.parcelTint,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.55,
    }),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.01;
  pad.receiveShadow = true;
  root.add(pad);

  // Stone / block plinth
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW + 0.22, PLINTH_H, bodyD + 0.22),
    new THREE.MeshStandardMaterial({ color: HOUSE.plinth, roughness: 0.95, metalness: 0 }),
  );
  plinth.position.y = PLINTH_H / 2;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  root.add(plinth);

  // Cream plaster walls — box mass, never warped polygon
  const wallMat = new THREE.MeshStandardMaterial({
    color: HOUSE.wall,
    roughness: 0.86,
    metalness: 0.02,
    emissive: 0x1c1810,
    emissiveIntensity: 0.025,
  });
  const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(bodyW, WALL_H, bodyD), wallMat);
  wallMesh.position.y = PLINTH_H + WALL_H / 2;
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  root.add(wallMesh);

  // Wall plate / ring beam at eaves
  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW + 0.06, 0.14, bodyD + 0.06),
    new THREE.MeshStandardMaterial({ color: HOUSE.wallShade, roughness: 0.8, metalness: 0.04 }),
  );
  plate.position.y = PLINTH_H + WALL_H + 0.02;
  plate.castShadow = true;
  root.add(plate);

  // Openings — front (+Z) door + windows; side lights
  const frontZ = bodyD / 2 + 0.02;
  const sill = PLINTH_H + 1.05;
  addOpening(root, 1.05, 2.15, 0.12, 0, PLINTH_H + 1.2, frontZ, 0, false);
  addOpening(root, 1.15, 1.05, 0.1, -bodyW * 0.28, sill, frontZ, 0, true);
  addOpening(root, 1.15, 1.05, 0.1, bodyW * 0.28, sill, frontZ, 0, true);
  addOpening(root, 1.0, 1.0, 0.1, bodyW / 2 + 0.02, sill, 0, Math.PI / 2, true);
  addOpening(root, 1.0, 1.0, 0.1, -bodyW / 2 - 0.02, sill, 0, -Math.PI / 2, true);

  // Solid terracotta hip roof seated on the plate
  const roof = solidHipRoof(bodyW, bodyD, ROOF_H, OVERHANG);
  roof.position.y = PLINTH_H + WALL_H + 0.06;
  root.add(roof);

  // Soft eaves shadow band (reads as fascia depth)
  const fascia = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW + OVERHANG * 2 - 0.05, 0.1, bodyD + OVERHANG * 2 - 0.05),
    new THREE.MeshStandardMaterial({ color: HOUSE.fascia, roughness: 0.9, metalness: 0.02 }),
  );
  fascia.position.y = PLINTH_H + WALL_H + 0.04;
  fascia.castShadow = true;
  root.add(fascia);

  // Quiet edge lines (architectural, not CAD gold)
  const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(bodyW, WALL_H, bodyD), 20);
  const outline = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color: HOUSE.plinth, transparent: true, opacity: 0.18 }),
  );
  outline.position.y = PLINTH_H + WALL_H / 2;
  root.add(outline);

  const labelAt = new THREE.Vector3(0, PLINTH_H + WALL_H * 0.55, bodyD / 2 + 0.2);
  const extent = Math.max(bodyW, bodyD, PLINTH_H + WALL_H + ROOF_H);

  return { root, wallMesh, wallMat, outline, labelAt, extent };
}

/** Kept for multi-floor optional use — solid hip over a plan rectangle. */
export function createHipRoof(ring: V2[], eavesY: number): THREE.Group {
  const obb = orientedBounds(ring);
  const g = new THREE.Group();
  g.position.set(obb.cx, eavesY, obb.cz);
  g.rotation.y = -obb.angle;
  const mesh = solidHipRoof(obb.halfW * 2, obb.halfD * 2, ROOF_H, OVERHANG * 0.6);
  g.add(mesh);
  return g;
}

export function extrudeFootprint(_ring: V2[], _height: number): THREE.BufferGeometry | null {
  return null;
}

export function createSandGround(extent: number): THREE.Group {
  const g = new THREE.Group();
  const sand = new THREE.Mesh(
    new THREE.CircleGeometry(extent * 1.7, 72),
    new THREE.MeshStandardMaterial({ color: HOUSE.sand, roughness: 1, metalness: 0 }),
  );
  sand.rotation.x = -Math.PI / 2;
  sand.position.y = -0.04;
  sand.receiveShadow = true;
  g.add(sand);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(extent * 0.4, extent * 1.25, 72),
    new THREE.MeshBasicMaterial({
      color: HOUSE.sandRing,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.001;
  g.add(ring);
  return g;
}

export { WALL_H, ROOF_H, FLOOR_GAP, PLINTH_H };
