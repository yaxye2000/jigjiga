export type V2 = [number, number];

/** Outer rings of a (Multi)Polygon parcel geometry, without the closing duplicate vertex. */
export function outerRings(geom: GeoJSON.Geometry): V2[][] {
  const polys: GeoJSON.Position[][][] =
    geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  const rings: V2[][] = [];
  for (const poly of polys) {
    const r = poly[0];
    if (!r || r.length < 4) continue;
    const last = r[r.length - 1];
    const closed = r[0][0] === last[0] && r[0][1] === last[1];
    const src = closed ? r.slice(0, -1) : r;
    rings.push(src.map((c) => [c[0], c[1]] as V2));
  }
  return rings;
}

/** Shift rings so their vertex centroid sits at (0, 0). Keeps UTM numbers small for 3D. */
export function centreRings(rings: V2[][]): V2[][] {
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
  return rings.map((r) => r.map(([x, y]) => [x - cx, y - cy] as V2));
}
