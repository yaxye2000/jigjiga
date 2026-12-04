import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { DemoBuilding, UnitRecord } from '../../lib/buildingModel';
import { centreRings, type V2 } from '../../lib/footprint';

/**
 * Three.js scene for the Multi-Unit Building Explorer.
 * Walls are split per unit (one merged mesh per unit), glazed facade bands and
 * storefronts are layered on top, the roof follows the parcel outline, and labels
 * are DOM overlays projected each frame. Units are picked by raycasting.
 */

const FLOOR_H = 3.2; // metres per storey
const COLORS = {
  wall: 0xd7e7f6,
  office: 0xcadcf2,
  shop: 0xf3dfb0,
  residential: 0xe8f0f8,
  podium: 0xcbd8e6,
  slab: 0xfafcff,
  roof: 0x4f6788,
  roofAccent: 0x2c4565,
  equipment: 0x7f96b2,
  ground: 0xe6edf6,
  glow: 0xbfdcff,
  glass: 0x8fb9ea,
  storefront: 0xaed2ff,
  frame: 0xeef5ff,
  selected: 0x2563eb,
  hover: 0x74a8ff,
  edge: 0x486277,
  selectedEdge: 0xf59e0b,
};

export type BuildingScene = {
  setSelected: (unitId: string | null) => void;
  rotate: (deltaDeg: number) => void;
  reset: () => void;
  dispose: () => void;
};

export type BuildingSceneOptions = {
  container: HTMLElement;
  building: DemoBuilding;
  rings: V2[][];
  selectedUnitId: string | null;
  levelLabel: (floor: number) => string;
  onPick: (unitId: string) => void;
  onAngle: (deg: number) => void;
};

type UnitMesh = {
  unit: UnitRecord;
  mesh: THREE.Mesh;
  edges: THREE.LineSegments;
  baseColor: THREE.Color;
};

type Tween = {
  a0: number;
  a1: number;
  p0: number;
  p1: number;
  r0: number;
  r1: number;
  start: number;
  dur: number;
};

const DEFAULT_AZIMUTH = THREE.MathUtils.degToRad(32);
const DEFAULT_POLAR = THREE.MathUtils.degToRad(60);
const TWEEN_MS = 520;

const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const wrapPi = (a: number) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

export function createBuildingScene(opts: BuildingSceneOptions): BuildingScene {
  const { container, building } = opts;
  const rings = centreRings(opts.rings);
  const floors = building.floors;
  const roofY = floors * FLOOR_H;

  // Footprint extent (metres) → camera and shadow sizing.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let rightmost: [number, number] = [0, 0];
  for (const r of rings) {
    for (const [x, y] of r) {
      if (x < minX) minX = x;
      if (x > maxX) {
        maxX = x;
        rightmost = [x, y];
      }
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const extent = Math.max(maxX - minX, maxY - minY, roofY, 8);

  // --- Renderer, label layer ----------------------------------------------
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'bx-canvas';
  container.appendChild(renderer.domElement);

  const labelLayer = document.createElement('div');
  labelLayer.className = 'bx-labels';
  container.appendChild(labelLayer);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xa6b7cf, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.65);
  sun.position.set(extent * 2, extent * 4, extent * 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sh = extent * 2.2;
  sun.shadow.camera.left = -sh;
  sun.shadow.camera.right = sh;
  sun.shadow.camera.top = sh;
  sun.shadow.camera.bottom = -sh;
  sun.shadow.camera.far = extent * 12;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0008;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd9ff, 0.65);
  fill.position.set(-extent * 2.2, extent * 1.9, extent * 1.2);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 0.45);
  rim.position.set(0, extent * 2.4, -extent * 2.5);
  scene.add(rim);

  // Ground disc that catches the building's shadow.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(extent * 1.9, 64),
    new THREE.MeshStandardMaterial({ color: COLORS.ground, roughness: 0.94, metalness: 0.02 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  scene.add(ground);
  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(extent * 1.45, 64),
    new THREE.MeshBasicMaterial({ color: COLORS.glow, transparent: true, opacity: 0.18 }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.01;
  scene.add(glow);

  // --- Geometry: walls split per unit, roof from the outline ---------------
  const root = new THREE.Group();
  scene.add(root);

  const byFloor = new Map<number, UnitRecord[]>();
  for (const u of building.units) {
    const list = byFloor.get(u.floor) ?? [];
    list.push(u);
    byFloor.set(u.floor, list);
  }
  for (const list of byFloor.values()) list.sort((a, b) => a.letter.localeCompare(b.letter));

  const unitInfo = new Map<string, UnitRecord>();
  for (const u of building.units) unitInfo.set(u.id, u);

  // Map a local (x, y) footprint point at height z to world space: north → -z.
  const toWorld = (x: number, y: number, z: number): [number, number, number] => [x, z, -y];
  const wallPositions = new Map<string, number[]>();
  const glassPositions: number[] = [];
  const framePositions: number[] = [];

  function pushQuad(target: number[], a: [number, number, number], b: [number, number, number], c: [number, number, number], d: [number, number, number]) {
    target.push(...a, ...b, ...c, ...a, ...c, ...d);
  }

  for (const r of rings) {
    const n = r.length;
    let area2 = 0;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = r[i];
      const [x1, y1] = r[(i + 1) % n];
      area2 += x0 * y1 - x1 * y0;
    }
    const orient = area2 >= 0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = r[i];
      const [bx, by] = r[(i + 1) % n];
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy);
      const nx = (orient * dy) / Math.max(len, 1e-6);
      const ny = (-orient * dx) / Math.max(len, 1e-6);
      for (let floor = 1; floor <= floors; floor++) {
        const units = byFloor.get(floor) ?? [];
        const slots = Math.max(1, units.length);
        const z0 = (floor - 1) * FLOOR_H;
        const z1 = floor * FLOOR_H;
        for (let j = 0; j < slots; j++) {
          const t0 = j / slots;
          const t1 = (j + 1) / slots;
          const p0x = ax + (bx - ax) * t0;
          const p0y = ay + (by - ay) * t0;
          const p1x = ax + (bx - ax) * t1;
          const p1y = ay + (by - ay) * t1;
          const key = units[j]?.id ?? `wall-${floor}`;
          let arr = wallPositions.get(key);
          if (!arr) {
            arr = [];
            wallPositions.set(key, arr);
          }
          // Two triangles per wall section; DoubleSide handles winding.
          arr.push(
            ...toWorld(p0x, p0y, z0),
            ...toWorld(p1x, p1y, z0),
            ...toWorld(p1x, p1y, z1),
            ...toWorld(p0x, p0y, z0),
            ...toWorld(p1x, p1y, z1),
            ...toWorld(p0x, p0y, z1),
          );

          const segDx = p1x - p0x;
          const segDy = p1y - p0y;
          const segLen = Math.hypot(segDx, segDy);
          if (segLen < 2.1) continue;
          const inset = Math.min(0.62, segLen * 0.16);
          const side = 0.1;
          const fx0 = p0x + (segDx / segLen) * inset + nx * side;
          const fy0 = p0y + (segDy / segLen) * inset + ny * side;
          const fx1 = p1x - (segDx / segLen) * inset + nx * side;
          const fy1 = p1y - (segDy / segLen) * inset + ny * side;

          if (floor === 1) {
            const sill = z0 + 0.38;
            const head = z1 - 0.52;
            pushQuad(
              glassPositions,
              toWorld(fx0, fy0, sill),
              toWorld(fx1, fy1, sill),
              toWorld(fx1, fy1, head),
              toWorld(fx0, fy0, head),
            );
            const mullionT = 0.03;
            const mx0 = (fx0 + fx1) / 2 - nx * mullionT;
            const my0 = (fy0 + fy1) / 2 - ny * mullionT;
            const mx1 = (fx0 + fx1) / 2 + nx * mullionT;
            const my1 = (fy0 + fy1) / 2 + ny * mullionT;
            pushQuad(
              framePositions,
              toWorld(mx0, my0, sill),
              toWorld(mx1, my1, sill),
              toWorld(mx1, my1, head),
              toWorld(mx0, my0, head),
            );
          } else {
            const sill = z0 + 1.02;
            const head = z1 - 0.82;
            pushQuad(
              glassPositions,
              toWorld(fx0, fy0, sill),
              toWorld(fx1, fy1, sill),
              toWorld(fx1, fy1, head),
              toWorld(fx0, fy0, head),
            );
            const rail = 0.14;
            pushQuad(
              framePositions,
              toWorld(fx0, fy0, sill - rail),
              toWorld(fx1, fy1, sill - rail),
              toWorld(fx1, fy1, sill),
              toWorld(fx0, fy0, sill),
            );
            pushQuad(
              framePositions,
              toWorld(fx0, fy0, head),
              toWorld(fx1, fy1, head),
              toWorld(fx1, fy1, head + rail),
              toWorld(fx0, fy0, head + rail),
            );
          }
        }
      }
    }
  }

  const unitMeshes = new Map<string, UnitMesh>();
  const pickables: THREE.Mesh[] = [];

  function colorForUnit(unit: UnitRecord): number {
    if (unit.floor === 1) return COLORS.shop;
    if (unit.kind === 'office') return COLORS.office;
    if (unit.kind === 'residential') return COLORS.residential;
    return COLORS.wall;
  }

  for (const [key, positions] of wallPositions) {
    const unit = unitInfo.get(key);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: unit ? colorForUnit(unit) : COLORS.wall,
      roughness: 0.42,
      metalness: 0.04,
      emissive: 0x0f172a,
      emissiveIntensity: 0.025,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geom, 20),
      new THREE.LineBasicMaterial({ color: COLORS.edge, transparent: true, opacity: 0.4 }),
    );
    root.add(mesh, edges);
    if (unit) {
      mesh.userData.unitId = unit.id;
      pickables.push(mesh);
      unitMeshes.set(unit.id, { unit, mesh, edges, baseColor: mat.color.clone() });
    }
  }

  if (glassPositions.length) {
    const glassGeom = new THREE.BufferGeometry();
    glassGeom.setAttribute('position', new THREE.Float32BufferAttribute(glassPositions, 3));
    glassGeom.computeVertexNormals();
    const glass = new THREE.Mesh(
      glassGeom,
      new THREE.MeshPhysicalMaterial({
        color: COLORS.glass,
        roughness: 0.08,
        metalness: 0.08,
        transmission: 0.22,
        transparent: true,
        opacity: 0.88,
        clearcoat: 0.9,
        clearcoatRoughness: 0.08,
        side: THREE.DoubleSide,
      }),
    );
    root.add(glass);
  }

  if (framePositions.length) {
    const frameGeom = new THREE.BufferGeometry();
    frameGeom.setAttribute('position', new THREE.Float32BufferAttribute(framePositions, 3));
    frameGeom.computeVertexNormals();
    const frames = new THREE.Mesh(
      frameGeom,
      new THREE.MeshStandardMaterial({
        color: COLORS.frame,
        roughness: 0.28,
        metalness: 0.12,
        emissive: COLORS.roofAccent,
        emissiveIntensity: 0.04,
        side: THREE.DoubleSide,
      }),
    );
    root.add(frames);
  }

  const slabMat = new THREE.MeshStandardMaterial({
    color: COLORS.slab,
    roughness: 0.28,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: COLORS.roof,
    roughness: 0.5,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const roofCapMat = new THREE.MeshStandardMaterial({
    color: COLORS.roofAccent,
    roughness: 0.38,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const podiumMat = new THREE.MeshStandardMaterial({
    color: COLORS.podium,
    roughness: 0.48,
    metalness: 0.06,
  });
  const equipmentMat = new THREE.MeshStandardMaterial({
    color: COLORS.equipment,
    roughness: 0.5,
    metalness: 0.16,
  });
  for (const r of rings) {
    const shape = new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y)));
    const podium = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.42, bevelEnabled: false }),
      podiumMat,
    );
    podium.rotation.x = -Math.PI / 2;
    podium.position.y = -0.42;
    podium.castShadow = true;
    podium.receiveShadow = true;
    root.add(podium);
    for (let floor = 1; floor < floors; floor++) {
      const slab = new THREE.Mesh(new THREE.ShapeGeometry(shape), slabMat);
      slab.rotation.x = -Math.PI / 2;
      slab.position.y = floor * FLOOR_H + 0.03;
      slab.receiveShadow = true;
      root.add(slab);
    }
    const roof = new THREE.Mesh(new THREE.ShapeGeometry(shape), roofMat);
    // Lay the shape flat: (x, y, 0) → (x, 0, -y), matching the walls.
    roof.rotation.x = -Math.PI / 2;
    roof.position.y = roofY;
    roof.castShadow = true;
    roof.receiveShadow = true;
    root.add(roof);
    const roofCap = new THREE.Mesh(new THREE.ShapeGeometry(shape), roofCapMat);
    roofCap.rotation.x = -Math.PI / 2;
    roofCap.position.y = roofY + 0.12;
    root.add(roofCap);
    const parapet = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.26, bevelEnabled: false }),
      roofCapMat,
    );
    parapet.rotation.x = -Math.PI / 2;
    parapet.position.y = roofY;
    parapet.castShadow = true;
    root.add(parapet);
  }

  // Simple rooftop equipment cluster adds realism without changing picking.
  const roofBoxA = new THREE.Mesh(new THREE.BoxGeometry(extent * 0.16, 0.9, extent * 0.09), equipmentMat);
  roofBoxA.position.set(-extent * 0.14, roofY + 0.55, 0);
  roofBoxA.castShadow = true;
  roofBoxA.receiveShadow = true;
  root.add(roofBoxA);
  const roofBoxB = new THREE.Mesh(new THREE.BoxGeometry(extent * 0.11, 0.55, extent * 0.07), equipmentMat);
  roofBoxB.position.set(extent * 0.04, roofY + 0.35, -extent * 0.08);
  roofBoxB.castShadow = true;
  roofBoxB.receiveShadow = true;
  root.add(roofBoxB);

  // --- Camera & controls ---------------------------------------------------
  const target = new THREE.Vector3(0, roofY * 0.45, 0);
  const camera = new THREE.PerspectiveCamera(29, 1, 0.5, extent * 40);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.minDistance = extent * 0.95;
  controls.maxDistance = extent * 5;
  controls.maxPolarAngle = Math.PI * 0.47;

  const defaultRadius = extent * 2.5;

  function placeCamera(az: number, polar: number, radius: number) {
    const offset = new THREE.Vector3().setFromSpherical(new THREE.Spherical(radius, polar, az));
    camera.position.copy(target).add(offset);
    camera.lookAt(target);
  }
  placeCamera(DEFAULT_AZIMUTH, DEFAULT_POLAR, defaultRadius);
  controls.update();

  // --- Tweens (rotate / reset) --------------------------------------------
  let tween: Tween | null = null;

  function currentSpherical() {
    const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(target));
    return s;
  }

  function animateTo(az1: number, pol1: number, r1: number) {
    const s = currentSpherical();
    tween = {
      a0: s.theta,
      a1: az1,
      p0: s.phi,
      p1: pol1,
      r0: s.radius,
      r1,
      start: performance.now(),
      dur: TWEEN_MS,
    };
  }

  // --- Lighting & picking ---------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let selectedId: string | null = opts.selectedUnitId;
  let hoveredId: string | null = null;

  function pickAt(clientX: number, clientY: number): string | null {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(pickables, false)[0];
    return (hit?.object.userData.unitId as string | undefined) ?? null;
  }

  function refreshColors() {
    for (const [id, um] of unitMeshes) {
      const mat = um.mesh.material as THREE.MeshStandardMaterial;
      const edgeMat = um.edges.material as THREE.LineBasicMaterial;
      if (id === selectedId) {
        mat.color.set(COLORS.selected);
        mat.emissive.set(COLORS.selected);
        mat.emissiveIntensity = 0.16;
        edgeMat.color.set(COLORS.selectedEdge);
        edgeMat.opacity = 1;
      } else if (id === hoveredId) {
        mat.color.set(COLORS.hover);
        mat.emissive.set(0x0f172a);
        mat.emissiveIntensity = 0.04;
        edgeMat.color.set(COLORS.edge);
        edgeMat.opacity = 0.6;
      } else {
        mat.color.copy(um.baseColor);
        mat.emissive.set(0x0f172a);
        mat.emissiveIntensity = 0.025;
        edgeMat.color.set(COLORS.edge);
        edgeMat.opacity = 0.4;
      }
    }
  }
  refreshColors();

  let downAt: { x: number; y: number } | null = null;
  const onPointerDown = (e: PointerEvent) => {
    downAt = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 5) return; // it was a drag, not a click
    const id = pickAt(e.clientX, e.clientY);
    if (id) opts.onPick(id);
  };
  let lastHover: string | null = null;
  const onPointerMove = (e: PointerEvent) => {
    if (e.buttons) {
      renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    const id = pickAt(e.clientX, e.clientY);
    renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
    if (id !== lastHover) {
      lastHover = id;
      hoveredId = id;
      refreshColors();
    }
  };
  const onPointerLeave = () => {
    lastHover = null;
    hoveredId = null;
    refreshColors();
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerleave', onPointerLeave);

  // --- Level labels (DOM overlay) ------------------------------------------
  const labelEls: { el: HTMLDivElement; at: THREE.Vector3 }[] = [];
  for (let floor = 1; floor <= floors; floor++) {
    const el = document.createElement('div');
    el.className = 'bx-level';
    el.textContent = opts.levelLabel(floor);
    labelLayer.appendChild(el);
    const z = (floor - 0.5) * FLOOR_H;
    const at = new THREE.Vector3(...toWorld(rightmost[0] + 1.5, rightmost[1], z));
    labelEls.push({ el, at });
  }

  // --- Resize & loop -------------------------------------------------------
  let width = 1;
  let height = 1;
  function resize() {
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  let lastAngle = -1;
  let rafId = 0;
  const tmp = new THREE.Vector3();
  function frame(now: number) {
    rafId = requestAnimationFrame(frame);
    if (tween) {
      const k = Math.min(1, (now - tween.start) / tween.dur);
      const e = easeInOut(k);
      const az = tween.a0 + (tween.a1 - tween.a0) * e;
      const pol = tween.p0 + (tween.p1 - tween.p0) * e;
      const rad = tween.r0 + (tween.r1 - tween.r0) * e;
      placeCamera(az, pol, rad);
      if (k >= 1) tween = null;
    }
    controls.update();

    for (const { el, at } of labelEls) {
      tmp.copy(at).project(camera);
      const x = ((tmp.x + 1) / 2) * width;
      const y = ((1 - tmp.y) / 2) * height;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.opacity = tmp.z < 1 ? '1' : '0';
    }

    const deg = Math.round((((controls.getAzimuthalAngle() * 180) / Math.PI) % 360 + 360) % 360);
    if (deg !== lastAngle) {
      lastAngle = deg;
      opts.onAngle(deg);
    }
    if (selectedId) {
      const active = unitMeshes.get(selectedId);
      if (active) {
        const pulse = 0.55 + 0.45 * Math.sin(now / 280);
        const mat = active.mesh.material as THREE.MeshStandardMaterial;
        const edgeMat = active.edges.material as THREE.LineBasicMaterial;
        mat.emissive.set(COLORS.selected);
        mat.emissiveIntensity = 0.08 + pulse * 0.18;
        edgeMat.opacity = 0.82 + pulse * 0.18;
      }
    }
    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(frame);

  // --- Public handle -------------------------------------------------------
  return {
    setSelected(unitId) {
      selectedId = unitId;
      refreshColors();
    },
    rotate(deltaDeg) {
      const s = currentSpherical();
      animateTo(s.theta + THREE.MathUtils.degToRad(deltaDeg), s.phi, s.radius);
    },
    reset() {
      const s = currentSpherical();
      animateTo(s.theta + wrapPi(DEFAULT_AZIMUTH - s.theta), DEFAULT_POLAR, defaultRadius);
    },
    dispose() {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      controls.dispose();
      scene.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => mat.dispose());
        }
      });
      slabMat.dispose();
      roofMat.dispose();
      roofCapMat.dispose();
      podiumMat.dispose();
      equipmentMat.dispose();
      renderer.dispose();
      // Release the WebGL context; browsers cap how many can stay alive.
      renderer.forceContextLoss();
      renderer.domElement.remove();
      labelLayer.remove();
    },
  };
}
