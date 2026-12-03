import type { PathOptions } from 'leaflet';

/**
 * Official CIVIS / admin-portal planning colours (land-use overlay only).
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
      ? 2.4
      : key === 'Collector Road' || key === 'Sub Arterial Street'
        ? 1.8
        : 1.3;
  return {
    color: colorFor(ROAD_COLORS, key),
    weight: named ? base + 0.4 : base,
    opacity: 0.9,
  };
}

/** Imagery: thin white centerlines — ortho stays the hero. */
export function roadStyleImagery(feature?: GeoJSON.Feature): PathOptions {
  const hier = feature?.properties?.Road_Hiera || feature?.properties?.Layer;
  const key = String(hier ?? '').trim();
  const major = key === 'Principal Arterial Street' || key === 'Express way';
  const collector = key === 'Collector Road' || key === 'Sub Arterial Street';
  return {
    color: '#ffffff',
    weight: major ? 1.7 : collector ? 1.25 : 1.0,
    opacity: 0.92,
  };
}

/** Matched parcels — solid blue polygons, easy to read on ortho. */
export function parcelImageryStyle(): PathOptions {
  return {
    color: '#1d4ed8',
    weight: 1.2,
    opacity: 1,
    fillColor: '#2563eb',
    fillOpacity: 0.55,
  };
}

/** Selected parcel — fuller blue so the pick is obvious. */
export const SELECTED_PARCEL_STYLE: PathOptions = {
  color: '#1e3a8a',
  weight: 2.6,
  opacity: 1,
  fillColor: '#3b82f6',
  fillOpacity: 0.75,
};

/** Urban blocks — very light dashed frame only. */
export function blockStyle(): PathOptions {
  return {
    color: '#e2e8f0',
    weight: 0.7,
    opacity: 0.28,
    dashArray: '5 4',
    fillColor: '#e2e8f0',
    fillOpacity: 0,
  };
}

/** District extents — optional chrome only. */
export function DISTRICT_OUTLINE_STYLE(): PathOptions {
  return {
    color: '#fdba74',
    weight: 1.25,
    opacity: 0.7,
    dashArray: '7 5',
    fillColor: '#fb923c',
    fillOpacity: 0,
  };
}

/** Parcel-to-parcel route overlay roles from routeOverlayFC. */
export function routeStyle(feature?: GeoJSON.Feature): PathOptions {
  const role = String(feature?.properties?.role ?? '');
  if (role === 'access') {
    return { color: '#0f766e', weight: 2.2, opacity: 0.9, dashArray: '4 3' };
  }
  if (role === 'alternative' || role === 'primary-ghost') {
    return { color: '#94a3b8', weight: 2.5, opacity: 0.45, dashArray: '7 6' };
  }
  if (role === 'alternative-active') {
    return { color: '#c2410c', weight: 5, opacity: 0.92 };
  }
  // Primary = shortest / nearest way (bold blue).
  return { color: '#1d4ed8', weight: 6, opacity: 0.98 };
}
