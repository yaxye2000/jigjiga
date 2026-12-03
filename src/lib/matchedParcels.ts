/**
 * Normalise Dudahid_Matched_Only GeoJSON (EPSG:20138) for map + addressing.
 * Source geometries stay in Adindan metres — never reprojected.
 */

function normalizeLandUse(raw: unknown): string {
  const s = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  if (!s) return 'R-1';
  if (s === 'R1' || s === 'R-1') return 'R-1';
  if (s === 'R2' || s === 'R-2' || s === 'RR2') return 'R-2';
  if (s === 'R3' || s === 'R-3') return 'R';
  if (s === 'CO' || s.startsWith('CO')) return 'CO';
  if (s === 'WR') return 'RE';
  return s.length <= 6 ? s : 'R-1';
}

/** Drop heavy WKT blobs; stamp OBJECTID / zoning for the existing map stack. */
export function normalizeMatchedParcels(
  fc: GeoJSON.FeatureCollection,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];

  for (let i = 0; i < fc.features.length; i++) {
    const f = fc.features[i];
    if (!f?.geometry) continue;
    const p = (f.properties ?? {}) as Record<string, unknown>;
    const recordId = Number(p.RECORD_ID ?? p.SOURCE_OBJECTID ?? i + 1);
    if (!Number.isFinite(recordId)) continue;

    const {
      GEOMETRY_WKT_WGS84: _wkt,
      CENTROID_LONGITUDE: _clon,
      CENTROID_LATITUDE: _clat,
      ...rest
    } = p;

    features.push({
      type: 'Feature',
      properties: {
        ...rest,
        OBJECTID: recordId,
        OBJECTID_1: recordId,
        RECORD_ID: recordId,
        General_La: normalizeLandUse(p.LAND_USE),
        Shape_Area: p.SHAPE_AREA_SQM != null ? Number(p.SHAPE_AREA_SQM) : null,
        Shape_Length: p.SHAPE_LENGTH_M != null ? Number(p.SHAPE_LENGTH_M) : null,
        Site_No: String(p.FILE_NO_RAW ?? recordId),
        File_No: String(p.FILE_NO_RAW ?? ''),
        Owner: String(p.OWNER_FULL_NAME ?? '').trim(),
        Phone: p.PHONE != null && String(p.PHONE).trim() ? String(p.PHONE).trim() : '',
        Digitized: 1,
        Pilot_Sect: 'Dudahiddi',
        Source: 'Dudahid_Matched_Only',
      },
      geometry: f.geometry,
    });
  }

  return { type: 'FeatureCollection', features };
}
