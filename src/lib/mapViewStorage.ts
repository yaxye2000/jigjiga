/** Persist map view + selection across refresh (Adindan metre CRS). */

/** Bump key when open behaviour changes so stale zooms do not trap leaders. */
const VIEW_KEY = 'jigjiga.mapView.v7';
const SELECT_KEY = 'jigjiga.selectedId.v1';
const LEGACY_VIEW_KEYS = [
  'jigjiga.mapView.v1',
  'jigjiga.mapView.v2',
  'jigjiga.mapView.v3',
  'jigjiga.mapView.v4',
  'jigjiga.mapView.v5',
  'jigjiga.mapView.v6',
];

export type SavedMapView = {
  lat: number; // northing
  lng: number; // easting
  zoom: number;
};

/** Max zoom persisted (align with MapCanvas ORTHO_MAX_ZOOM). */
const MAX_SAVED_ZOOM = 15;

export function clearLegacyMapViews(): void {
  try {
    for (const k of LEGACY_VIEW_KEYS) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

export function loadSavedMapView(): SavedMapView | null {
  try {
    clearLegacyMapViews();
    const raw = localStorage.getItem(VIEW_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as SavedMapView;
    if (
      typeof v.lat !== 'number' ||
      typeof v.lng !== 'number' ||
      typeof v.zoom !== 'number' ||
      !Number.isFinite(v.lat) ||
      !Number.isFinite(v.lng) ||
      !Number.isFinite(v.zoom)
    ) {
      return null;
    }
    return {
      ...v,
      zoom: Math.min(Math.max(0, v.zoom), MAX_SAVED_ZOOM),
    };
  } catch {
    return null;
  }
}

export function saveMapView(view: SavedMapView): void {
  try {
    localStorage.setItem(
      VIEW_KEY,
      JSON.stringify({
        ...view,
        zoom: Math.min(Math.max(0, view.zoom), MAX_SAVED_ZOOM),
      }),
    );
  } catch {
    /* ignore quota / private mode */
  }
}

export function loadSavedSelectedId(): string | null {
  try {
    return localStorage.getItem(SELECT_KEY);
  } catch {
    return null;
  }
}

export function saveSelectedId(id: string | null): void {
  try {
    if (!id) localStorage.removeItem(SELECT_KEY);
    else localStorage.setItem(SELECT_KEY, id);
  } catch {
    /* ignore */
  }
}
