import type { DemoBuilding, UnitRecord } from '../lib/buildingModel';
import { outerRings, type V2 } from '../lib/footprint';
import { t, type Lang } from '../lib/i18n';

/**
 * Lightweight 3D massing of a DEMO building: the parcel footprint extruded
 * floor by floor in an isometric SVG. Each floor is split into one wall
 * section per unit, so clicking a wall section selects that unit.
 * No 3D engine needed — coordinates are Adindan UTM metres.
 */

const FLOOR_H = 3.2; // metres per storey
const VIEW_W = 300;
const VIEW_H = 220;
const PAD = 14;
const COS30 = Math.cos(Math.PI / 6);

type V3 = [number, number, number];

type Face = {
  key: string;
  pts: V2[];
  depth: number;
  cls: string;
  unit?: UnitRecord;
};

type Label = { key: string; at: V2; text: string };

/** Isometric projection: x grows right-down, y grows left-down, z is up. Viewer at (+,+,+). */
function project(x: number, y: number, z: number): V2 {
  return [(x - y) * COS30, (x + y) * 0.5 - z];
}

function buildScene(rings: V2[][], building: DemoBuilding, selectedUnitId: string | null) {
  // Centre the footprint so the projection stays numerically tidy (UTM eastings are ~1e6).
  let sx = 0;
  let sy = 0;
  let count = 0;
  for (const r of rings) {
    for (const [x, y] of r) {
      sx += x;
      sy += y;
      count++;
    }
  }
  const cx = count ? sx / count : 0;
  const cy = count ? sy / count : 0;
  const local = rings.map((r) => r.map(([x, y]) => [x - cx, y - cy] as V2));

  const unitsByFloor = new Map<number, UnitRecord[]>();
  for (const u of building.units) {
    const list = unitsByFloor.get(u.floor) ?? [];
    list.push(u);
    unitsByFloor.set(u.floor, list);
  }
  for (const list of unitsByFloor.values()) list.sort((a, b) => a.letter.localeCompare(b.letter));

  const roofZ = building.floors * FLOOR_H;
  const faces: Face[] = [];
  const labelAt = new Map<number, V3>();

  for (const [ri, r] of local.entries()) {
    const n = r.length;
    let area2 = 0;
    for (let i = 0; i < n; i++) {
      const [x0, y0] = r[i];
      const [x1, y1] = r[(i + 1) % n];
      area2 += x0 * y1 - x1 * y0;
    }
    const orient = area2 >= 0 ? 1 : -1;

    for (let i = 0; i < n; i++) {
      const a = r[i];
      const b = r[(i + 1) % n];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len < 0.05) continue;
      // Outward normal for this ring's winding.
      const nx = orient * dy;
      const ny = -orient * dx;
      // Visible from the viewer at (+,+,+) only when facing towards +x/+y.
      if (nx + ny <= 1e-6 * len) continue;
      const shadeB = Math.abs(ny) > Math.abs(nx);

      for (let floor = 1; floor <= building.floors; floor++) {
        const units = unitsByFloor.get(floor) ?? [];
        const slots = Math.max(1, units.length);
        const z0 = (floor - 1) * FLOOR_H;
        const z1 = floor * FLOOR_H;
        for (let j = 0; j < slots; j++) {
          const t0 = j / slots;
          const t1 = (j + 1) / slots;
          const p0x = a[0] + dx * t0;
          const p0y = a[1] + dy * t0;
          const p1x = a[0] + dx * t1;
          const p1y = a[1] + dy * t1;
          const unit = units[j];
          const ground = floor === 1;
          const cls = [
            ground ? (shadeB ? 'b3d-g2' : 'b3d-g1') : shadeB ? 'b3d-u2' : 'b3d-u1',
            unit ? 'unit' : '',
            unit && unit.id === selectedUnitId ? 'active' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const corners: V3[] = [
            [p0x, p0y, z0],
            [p1x, p1y, z0],
            [p1x, p1y, z1],
            [p0x, p0y, z1],
          ];
          const projected = corners.map(([x, y, z]) => project(x, y, z));
          const depth =
            corners.reduce((s, [x, y, z]) => s + x + y + z, 0) / corners.length;
          faces.push({
            key: `w-${ri}-${i}-${floor}-${j}`,
            pts: projected,
            depth,
            cls,
            unit,
          });
          if (!labelAt.has(floor) && j === 0) {
            labelAt.set(floor, [(p0x + p1x) / 2, (p0y + p1y) / 2, (z0 + z1) / 2]);
          }
        }
      }
    }
  }

  faces.sort((p, q) => p.depth - q.depth);

  // Roof last (always on top of walls from this viewpoint).
  for (const [ri, r] of local.entries()) {
    faces.push({
      key: `roof-${ri}`,
      pts: r.map(([x, y]) => project(x, y, roofZ)),
      depth: Infinity,
      cls: 'b3d-roof',
    });
  }

  // Fit everything into the viewBox.
  const all = faces.flatMap((f) => f.pts);
  const labelPts: Label[] = [...labelAt.entries()].map(([floor, [x, y, z]]) => ({
    key: `label-${floor}`,
    at: project(x, y, z),
    text: floor === 1 ? 'G' : String(floor),
  }));
  const allPts = [...all, ...labelPts.map((l) => l.at)];
  const minX = Math.min(...allPts.map((p) => p[0]));
  const maxX = Math.max(...allPts.map((p) => p[0]));
  const minY = Math.min(...allPts.map((p) => p[1]));
  const maxY = Math.max(...allPts.map((p) => p[1]));
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const availW = VIEW_W - PAD * 2;
  const availH = VIEW_H - PAD * 2;
  const scale = Math.min(availW / spanX, availH / spanY);
  const offX = PAD + (availW - spanX * scale) / 2;
  const offY = PAD + (availH - spanY * scale) / 2;
  const fit = ([x, y]: V2): V2 => [offX + (x - minX) * scale, offY + (y - minY) * scale];

  return {
    faces: faces.map((f) => ({ ...f, pts: f.pts.map(fit) })),
    labels: labelPts.map((l) => ({ ...l, at: fit(l.at) })),
  };
}

type Props = {
  lang: Lang;
  building: DemoBuilding;
  footprint: GeoJSON.Geometry;
  selectedUnitId?: string | null;
  onSelectUnit?: (unitId: string) => void;
};

export function Building3D({ lang, building, footprint, selectedUnitId = null, onSelectUnit }: Props) {
  const rings = outerRings(footprint);
  if (!rings.length) return null;
  const scene = buildScene(rings, building, selectedUnitId);

  return (
    <svg
      className="building-3d"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      role="img"
      aria-label={t(lang, 'view3d')}
    >
      {scene.faces.map((f) => {
        const unit = f.unit;
        return (
          <polygon
            key={f.key}
            className={`b3d-face ${f.cls}`}
            points={f.pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}
            onClick={unit && onSelectUnit ? () => onSelectUnit(unit.id) : undefined}
          >
            {unit ? (
              <title>{`${unit.unitLabel} · ${unit.businessName ?? t(lang, 'residentialUnit')}`}</title>
            ) : null}
          </polygon>
        );
      })}
      {scene.labels.map((l) => (
        <text key={l.key} className="b3d-label" x={l.at[0]} y={l.at[1]} textAnchor="middle">
          {l.text}
        </text>
      ))}
    </svg>
  );
}
