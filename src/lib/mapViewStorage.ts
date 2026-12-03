/** Persist map view + selection across refresh (Adindan metre CRS). */

const VIEW_KEY = 'jigjiga.mapView.v1';
const SELECT_KEY = 'jigjiga.selectedId.v1';

export type SavedMapView = {
  lat: number; // northing
  lng: number; // easting
  zoom: number;
};

export function loadSavedMapView(): SavedMapView | null {
  try {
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
    return v;
  } catch {
    return null;
  }
}

export function saveMapView(view: SavedMapView): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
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
