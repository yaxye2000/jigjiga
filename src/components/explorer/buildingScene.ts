import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { DemoBuilding, UnitRecord } from '../../lib/buildingModel';
import { centreRings, type V2 } from '../../lib/footprint';

/**
 * Product-style stacked floor slabs (isometric explorer).
 * Each storey is a soft blue plate; units split the plate; selection gets a
 * vivid blue fill + gold outline — inspired by registry UX, not CAD massing.
 */

const SLAB_H = 2.35;
const GAP = 0.28;
const ROOF_H = 0.22;
const COLORS = {
  idle: 0xd7e8f8,
  idleTop: 0xc5daf0,
  idleSide: 0xcfe0f2,
  vacant: 0xffffff,
  vacantEdge: 0xd4deea,
  roof: 0x3d5a80,
  ground: 0xe8eef6,
  groundRing: 0xd5e4f5,
  selected: 0x3b82f6,
  selectedTop: 0x2563eb,
  selectedEdge: 0xf5c542,
  hover: 0xa8c8f0,
  edge: 0x8aa3bf,
  soft: 0xb8cde3,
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
  outline: THREE.LineSegments;
  group: THREE.Group;
  baseY: number;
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

const DEFAULT_AZIMUTH = THREE.MathUtils.degToRad(38);
const DEFAULT_POLAR = THREE.MathUtils.degToRad(58);
const TWEEN_MS = 480;

const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const wrapPi = (a: number) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

function unitCode(unit: UnitRecord, indexOnFloor: number): string {
  if (unit.floor === 1) return unit.unitLabel;
  return `L${unit.floor}-${String(indexOnFloor + 1).padStart(2, '0')}`;
}

function roundedBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  geo.computeVertexNormals();
  return geo;
}

export function createBuildingScene(opts: BuildingSceneOptions): BuildingScene {
  const { container, building } = opts;
  const rings = centreRings(opts.rings);
  const floors = building.floors;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const r of rings) {
    for (const [x, y] of r) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const footprintW = Math.max(maxX - minX, 6);
  const footprintD = Math.max(maxY - minY, 6);
  // Clean product massing: keep aspect, clamp to readable proportions.
  const aspect = footprintW / footprintD;
  const depth = 10;
  const width = THREE.MathUtils.clamp(depth * aspect, 7.5, 14);
  const stackH = floors * (SLAB_H + GAP) - GAP + ROOF_H;
  const extent = Math.max(width, depth, stackH, 10);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.className = 'bx-canvas';
  container.appendChild(renderer.domElement);

  const labelLayer = document.createElement('div');
  labelLayer.className = 'bx-labels';
  container.appendChild(labelLayer);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 0.72));
  scene.add(new THREE.HemisphereLight(0xf5f9ff, 0xb7c6da, 0.85));
  const sun = new THREE.DirectionalLight(0xffffff, 1.35);
  sun.position.set(extent * 1.8, extent * 3.2, extent * 1.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sh = extent * 2;
  sun.shadow.camera.left = -sh;
  sun.shadow.camera.right = sh;
  sun.shadow.camera.top = sh;
  sun.shadow.camera.bottom = -sh;
  sun.shadow.camera.far = extent * 10;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0006;
  sun.shadow.radius = 3;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xc9dbf5, 0.55);
  fill.position.set(-extent * 2, extent * 1.4, extent);
  scene.add(fill);

  // Soft ground plate
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(extent * 1.55, 72),
    new THREE.MeshStandardMaterial({ color: COLORS.ground, roughness: 0.96, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.04;
  ground.receiveShadow = true;
  scene.add(ground);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(extent * 0.55, extent * 1.05, 72),
    new THREE.MeshBasicMaterial({ color: COLORS.groundRing, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.005;
  scene.add(ring);

  const root = new THREE.Group();
  scene.add(root);

  const byFloor = new Map<number, UnitRecord[]>();
  for (const u of building.units) {
    const list = byFloor.get(u.floor) ?? [];
    list.push(u);
    byFloor.set(u.floor, list);
  }
  for (const list of byFloor.values()) list.sort((a, b) => a.letter.localeCompare(b.letter));

  const unitMeshes = new Map<string, UnitMesh>();
  const pickables: THREE.Mesh[] = [];
  const labelEls: { el: HTMLDivElement; at: THREE.Vector3; unitId: string }[] = [];

  const seam = 0.08; // gap between units on the same floor

  for (let floor = 1; floor <= floors; floor++) {
    const units = byFloor.get(floor) ?? [];
    const slots = Math.max(1, units.length);
    const y0 = (floor - 1) * (SLAB_H + GAP);
    const isTop = floor === floors;

    for (let j = 0; j < slots; j++) {
      const unit = units[j];
      const slotW = (width - seam * (slots - 1)) / slots;
      const x0 = -width / 2 + j * (slotW + seam) + slotW / 2;

      const group = new THREE.Group();
      group.position.set(x0, y0 + SLAB_H / 2, 0);

      const mat = new THREE.MeshStandardMaterial({
        color: slots > 1 && j > 0 && floor === 1 ? COLORS.vacant : COLORS.idle,
        roughness: 0.38,
        metalness: 0.04,
        emissive: 0x0b1a2e,
        emissiveIntensity: 0.02,
      });
      const mesh = new THREE.Mesh(roundedBox(slotW, SLAB_H, depth), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      // Slightly darker top face plate for depth (thin overlay box).
      const topMat = new THREE.MeshStandardMaterial({
        color: isTop ? COLORS.roof : COLORS.idleTop,
        roughness: isTop ? 0.55 : 0.32,
        metalness: isTop ? 0.08 : 0.03,
      });
      const top = new THREE.Mesh(new THREE.BoxGeometry(slotW * 0.995, 0.07, depth * 0.995), topMat);
      top.position.y = SLAB_H / 2 - 0.02;
      top.castShadow = true;
      group.add(top);

      if (isTop) {
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(slotW * 0.98, ROOF_H, depth * 0.98),
          new THREE.MeshStandardMaterial({ color: COLORS.roof, roughness: 0.5, metalness: 0.1 }),
        );
        cap.position.y = SLAB_H / 2 + ROOF_H / 2;
        cap.castShadow = true;
        group.add(cap);
      }

      const edges = new THREE.EdgesGeometry(roundedBox(slotW * 1.002, SLAB_H * 1.002, depth * 1.002), 18);
      const outline = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({
          color: slots > 1 && j > 0 && floor === 1 ? COLORS.vacantEdge : COLORS.edge,
          transparent: true,
          opacity: 0.55,
          linewidth: 2,
        }),
      );
      group.add(outline);
      root.add(group);

      if (unit) {
        mesh.userData.unitId = unit.id;
        pickables.push(mesh);
        unitMeshes.set(unit.id, {
          unit,
          mesh,
          outline,
          group,
          baseY: group.position.y,
        });

        const el = document.createElement('div');
        el.className = 'bx-level';
        el.textContent = `${opts.levelLabel(floor).toUpperCase()} · ${unitCode(unit, j)}`;
        labelLayer.appendChild(el);
        // Anchor on the front face centre of this slab.
        const at = new THREE.Vector3(x0, y0 + SLAB_H * 0.48, depth / 2 + 0.05);
        labelEls.push({ el, at, unitId: unit.id });
      }
    }
  }

  // Soft under-slab shadows (fake) for the exploded stack look.
  for (let floor = 1; floor <= floors; floor++) {
    const y = (floor - 1) * (SLAB_H + GAP) - 0.02;
    const soft = new THREE.Mesh(
      new THREE.PlaneGeometry(width * 1.02, depth * 1.02),
      new THREE.MeshBasicMaterial({ color: COLORS.soft, transparent: true, opacity: 0.22, side: THREE.DoubleSide }),
    );
    soft.rotation.x = -Math.PI / 2;
    soft.position.set(0, y, 0);
    root.add(soft);
  }

  const target = new THREE.Vector3(0, stackH * 0.42, 0);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.4, extent * 40);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = extent * 1.05;
  controls.maxDistance = extent * 4.2;
  controls.minPolarAngle = Math.PI * 0.28;
  controls.maxPolarAngle = Math.PI * 0.48;

  const defaultRadius = extent * 2.35;

  function placeCamera(az: number, polar: number, radius: number) {
    const offset = new THREE.Vector3().setFromSpherical(new THREE.Spherical(radius, polar, az));
    camera.position.copy(target).add(offset);
    camera.lookAt(target);
  }
  placeCamera(DEFAULT_AZIMUTH, DEFAULT_POLAR, defaultRadius);
  controls.update();

  let tween: Tween | null = null;
  function currentSpherical() {
    return new THREE.Spherical().setFromVector3(camera.position.clone().sub(target));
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
      const edgeMat = um.outline.material as THREE.LineBasicMaterial;
      const isVacantLook = um.unit.floor === 1 && um.unit.letter === 'B' && id !== selectedId && id !== hoveredId;

      if (id === selectedId) {
        mat.color.set(COLORS.selected);
        mat.emissive.set(COLORS.selectedTop);
        mat.emissiveIntensity = 0.22;
        edgeMat.color.set(COLORS.selectedEdge);
        edgeMat.opacity = 1;
        um.group.scale.set(1.035, 1.04, 1.035);
        um.group.position.y = um.baseY + 0.12;
      } else if (id === hoveredId) {
        mat.color.set(COLORS.hover);
        mat.emissive.set(0x123056);
        mat.emissiveIntensity = 0.06;
        edgeMat.color.set(COLORS.selectedEdge);
        edgeMat.opacity = 0.75;
        um.group.scale.set(1.015, 1.02, 1.015);
        um.group.position.y = um.baseY + 0.05;
      } else if (isVacantLook) {
        mat.color.set(COLORS.vacant);
        mat.emissive.set(0x0b1a2e);
        mat.emissiveIntensity = 0.01;
        edgeMat.color.set(COLORS.vacantEdge);
        edgeMat.opacity = 0.7;
        um.group.scale.set(1, 1, 1);
        um.group.position.y = um.baseY;
      } else {
        mat.color.set(COLORS.idle);
        mat.emissive.set(0x0b1a2e);
        mat.emissiveIntensity = 0.02;
        edgeMat.color.set(COLORS.edge);
        edgeMat.opacity = 0.5;
        um.group.scale.set(1, 1, 1);
        um.group.position.y = um.baseY;
      }

      for (const row of labelEls) {
        if (row.unitId === id) {
          row.el.classList.toggle('active', id === selectedId);
          row.el.classList.toggle('dim', selectedId != null && id !== selectedId);
        }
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
    if (moved > 5) return;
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

  let widthPx = 1;
  let heightPx = 1;
  function resize() {
    widthPx = Math.max(1, container.clientWidth);
    heightPx = Math.max(1, container.clientHeight);
    renderer.setSize(widthPx, heightPx);
    camera.aspect = widthPx / heightPx;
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
      placeCamera(
        tween.a0 + (tween.a1 - tween.a0) * e,
        tween.p0 + (tween.p1 - tween.p0) * e,
        tween.r0 + (tween.r1 - tween.r0) * e,
      );
      if (k >= 1) tween = null;
    }
    controls.update();

    for (const { el, at } of labelEls) {
      tmp.copy(at).applyMatrix4(root.matrixWorld).project(camera);
      const x = ((tmp.x + 1) / 2) * widthPx;
      const y = ((1 - tmp.y) / 2) * heightPx;
      el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.opacity = tmp.z > -1 && tmp.z < 1 ? '1' : '0';
    }

    const deg = Math.round((((controls.getAzimuthalAngle() * 180) / Math.PI) % 360 + 360) % 360);
    if (deg !== lastAngle) {
      lastAngle = deg;
      opts.onAngle(deg);
    }

    if (selectedId) {
      const active = unitMeshes.get(selectedId);
      if (active) {
        const pulse = 0.55 + 0.45 * Math.sin(now / 320);
        const mat = active.mesh.material as THREE.MeshStandardMaterial;
        const edgeMat = active.outline.material as THREE.LineBasicMaterial;
        mat.emissiveIntensity = 0.14 + pulse * 0.16;
        edgeMat.opacity = 0.85 + pulse * 0.15;
      }
    }
    renderer.render(scene, camera);
  }
  rafId = requestAnimationFrame(frame);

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
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      labelLayer.remove();
    },
  };
}
