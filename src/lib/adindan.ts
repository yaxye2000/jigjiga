import L from 'leaflet';
import proj4 from 'proj4';

/** EPSG:20138 — Adindan / UTM zone 38N (authoritative planning CRS). */
export const EPSG_20138 = 'EPSG:20138';

export const ADINDAN_UTM_38N =
  '+proj=utm +zone=38 +ellps=clrk80 +towgs84=-166,-15,204,0,0,0,0 +units=m +no_defs';

proj4.defs(EPSG_20138, ADINDAN_UTM_38N);

/**
 * Metre-per-pixel ladder (same as CIVIS Map View).
 * GeoJSON stays in Adindan metres — the map CRS consumes [easting, northing] directly.
 */
export const ADINDAN_METRE_RESOLUTIONS = [
  8192, 4096, 2048, 1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1, 0.5, 0.25, 0.125, 0.0625,
] as const;

/** Default centre as Leaflet LatLng(northing, easting). */
export const ADINDAN_DEFAULT_VIEW: [number, number] = [1_035_000, 257_000];

/** [easting, northing] metres → [lon, lat] degrees — only for basemap sync. */
export function adindanToWgs84(easting: number, northing: number): [number, number] {
  const [lon, lat] = proj4(EPSG_20138, 'WGS84', [easting, northing]);
  return [lon, lat];
}

/**
 * Flat Adindan metre CRS: GeoJSON [easting, northing] → LatLng(northing, easting).
 * Layer coordinates are never rewritten.
 */
export function createAdindanMetreCrs(): L.CRS {
  const resolutions = ADINDAN_METRE_RESOLUTIONS;
  return L.Util.extend({}, L.CRS.Simple, {
    code: EPSG_20138,
    projection: L.Projection.LonLat,
    transformation: new L.Transformation(1, 0, -1, 0),
    scale(zoom: number) {
      const z = Math.max(0, Math.min(resolutions.length - 1, Math.round(zoom)));
      return 1 / resolutions[z];
    },
    zoom(scale: number) {
      let best = 0;
      let bestDiff = Infinity;
      for (let z = 0; z < resolutions.length; z++) {
        const s = 1 / resolutions[z];
        const d = Math.abs(s - scale);
        if (d < bestDiff) {
          bestDiff = d;
          best = z;
        }
      }
      return best;
    },
    distance(latlng1: L.LatLngExpression, latlng2: L.LatLngExpression) {
      const a = L.latLng(latlng1);
      const b = L.latLng(latlng2);
      const dx = b.lng - a.lng;
      const dy = b.lat - a.lat;
      return Math.sqrt(dx * dx + dy * dy);
    },
  }) as L.CRS;
}

export function withAdindanCrsProperty(
  fc: GeoJSON.FeatureCollection,
): GeoJSON.FeatureCollection {
  return {
    ...fc,
    crs: {
      type: 'name',
      properties: { name: 'urn:ogc:def:crs:EPSG::20138' },
    },
  } as GeoJSON.FeatureCollection;
}
