import type { PathOptions } from 'leaflet';

/**
 * Official CIVIS / admin-portal planning colours.
 * Do not change — must match source GeoJSON symbology on planning canvas.
 */
export const ZONE_COLORS: Record<string, string> = {
  R: '#f4a259',
  'R-1': '#f6bd60',
  'R-2': '#e8963a',
  R2: '#d98324',
  CO: '#e15554',
  RE: '#3bb273',
  'RE-44': '#2a9d8f',
  S: '#7768ae',
  SF: '#9d8df1',
  AD: '#4d9de0',
  M: '#8d6b46',
  T: '#5c6b73',
  UA: '#b0a160',
};

export const ROAD_COLORS: Record<string, string> = {
  'Principal Arterial Street': '#d1495b',
  'Sub Arterial Street': '#edae49',
  'Collector Road': '#00798c',
  'Local Road': '#8895a7',
  'Express way': '#7b2cbf',
};

export const FALLBACK_COLOR = '#999999';

export function colorFor(palette: Record<string, string>, value: unknown): string {
  return palette[String(value ?? '').trim()] || FALLBACK_COLOR;
}

export function zoneStyle(feature?: GeoJSON.Feature): PathOptions {
  const zone = feature?.properties?.General_La;
  return {
    color: '#4b5563',
    weight: 0.6,
    opacity: 0.65,
    fillColor: colorFor(ZONE_COLORS, zone),
    fillOpacity: 0.55,
  };
}

export function roadStyle(feature?: GeoJSON.Feature): PathOptions {
  const hier = feature?.properties?.Road_Hiera || feature?.properties?.Layer;
  const key = String(hier ?? '').trim();
  const named = Boolean(feature?.properties?.Road_Name || feature?.properties?.Named_Road);
  const base =
    key === 'Principal Arterial Street' || key === 'Express way'
      ? 3.2
      : key === 'Collector Road' || key === 'Sub Arterial Street'
        ? 2.4
        : 1.8;
  return {
    color: colorFor(ROAD_COLORS, key),
    weight: named ? base + 0.6 : base,
    opacity: 0.95,
  };
}

/** Imagery overlay: cyan street centerlines on ortho. */
export function roadStyleImagery(feature?: GeoJSON.Feature): PathOptions {
  const hier = feature?.properties?.Road_Hiera || feature?.properties?.Layer;
  const key = String(hier ?? '').trim();
  const major = key === 'Principal Arterial Street' || key === 'Express way';
  const collector = key === 'Collector Road' || key === 'Sub Arterial Street';
  return {
    color: '#5ec8f0',
    weight: major ? 2.6 : collector ? 2.0 : 1.5,
    opacity: 0.92,
  };
}

/** Matched parcels on ortho — clear blue polygons (easy to see). */
export function parcelImageryStyle(): PathOptions {
  return {
    color: '#1d4ed8',
    weight: 1.4,
    opacity: 0.95,
    fillColor: '#3b82f6',
    fillOpacity: 0.32,
  };
}

export const SELECTED_PARCEL_STYLE: PathOptions = {
  color: '#1e3a8a',
  weight: 2.8,
  opacity: 1,
  fillColor: '#2563eb',
  fillOpacity: 0.5,
};

/** Road-face urban blocks — outline under parcels. */
export function blockStyle(): PathOptions {
  return {
    color: '#0f766e',
    weight: 1.1,
    opacity: 0.45,
    dashArray: '4 3',
    fillColor: '#14b8a6',
    fillOpacity: 0.03,
  };
}

/** Five-neighborhood imagery extents. */
export function DISTRICT_OUTLINE_STYLE(): PathOptions {
  return {
    color: '#b45309',
    weight: 1.6,
    opacity: 0.85,
    dashArray: '6 4',
    fillColor: '#f59e0b',
    fillOpacity: 0.02,
  };
}
