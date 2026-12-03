import L from 'leaflet';
import { ADINDAN_METRE_RESOLUTIONS, adindanToWgs84 } from './adindan';

export type BasemapId = 'none' | 'streets' | 'satellite' | 'ortho';

const WEB_MERCATOR_MPP_Z0 = 156543.03392804097;
const SAT_MAX = 17;
const STREETS_MAX = 19;
/** Rough Jigjiga centre for first underlay paint. */
const BOOT_VIEW: [number, number] = [9.35, 42.8];

function adindanMpp(zoom: number): number {
  const z = Math.max(0, Math.min(ADINDAN_METRE_RESOLUTIONS.length - 1, Math.round(zoom)));
  return ADINDAN_METRE_RESOLUTIONS[z];
}

function webMercatorMpp(zoom: number, latDeg: number): number {
  const cosLat = Math.max(0.2, Math.abs(Math.cos((latDeg * Math.PI) / 180)));
  return (WEB_MERCATOR_MPP_Z0 * cosLat) / 2 ** zoom;
}

function basemapMaxZoom(id: BasemapId): number {
  return id === 'streets' ? STREETS_MAX : SAT_MAX;
}

function maxAdindanZoomForBasemap(latDeg: number, id: BasemapId): number {
  const fullMax = ADINDAN_METRE_RESOLUTIONS.length - 1;
  if (id === 'none') return fullMax;
  const minMpp = webMercatorMpp(basemapMaxZoom(id), latDeg) * 0.85;
  let best = 0;
  for (let z = 0; z <= fullMax; z++) {
    if (ADINDAN_METRE_RESOLUTIONS[z] >= minMpp) best = z;
    else break;
  }
  return best;
}

function webMercatorZoomForAdindan(adindanZoom: number, latDeg: number, maxWm: number): number {
  const mpp = adindanMpp(adindanZoom);
  const cosLat = Math.max(0.2, Math.abs(Math.cos((latDeg * Math.PI) / 180)));
  const z = Math.log2((WEB_MERCATOR_MPP_Z0 * cosLat) / mpp);
  if (!Number.isFinite(z)) return 15;
  return Math.max(1, Math.min(maxWm, Math.round(z)));
}

function mapIsUsable(map: L.Map): boolean {
  const pane = (map as L.Map & { _mapPane?: HTMLElement })._mapPane;
  const host = map.getContainer();
  return Boolean(pane && host && host.isConnected && host.clientWidth > 0 && host.clientHeight > 0);
}

export type BasemapUnderlayHandle = {
  syncFromAdindan: (adindanMap: L.Map) => void;
  setActive: (id: BasemapId) => void;
  destroy: () => void;
};

export function createBasemapUnderlay(container: HTMLElement): BasemapUnderlayHandle {
  const el = container as HTMLElement & { _leaflet_id?: number };
  if (el._leaflet_id != null) {
    try {
      const existing = (el as unknown as { _leaflet?: L.Map })._leaflet;
      existing?.remove();
    } catch {
      /* ignore */
    }
    delete el._leaflet_id;
    el.innerHTML = '';
  }
  container.style.width = '100%';
  container.style.height = '100%';
  container.style.opacity = '0';

  let alive = true;
  let ready = false;
  let active: BasemapId = 'none';

  const map = L.map(container, {
    zoomControl: false,
    attributionControl: false,
    dragging: false,
    scrollWheelZoom: false,
    doubleClickZoom: false,
    boxZoom: false,
    keyboard: false,
    touchZoom: false,
    zoomSnap: 1,
    fadeAnimation: false,
  });

  const streets = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    maxNativeZoom: 19,
    updateWhenIdle: false,
    keepBuffer: 2,
  });
  const satellite = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 17,
      maxNativeZoom: 17,
      updateWhenIdle: false,
      keepBuffer: 2,
    },
  );

  map.whenReady(() => {
    if (!alive) return;
    map.invalidateSize({ animate: false });
    try {
      map.setView(BOOT_VIEW, 13, { animate: false });
      ready = true;
    } catch {
      ready = false;
    }
  });

  const safeSetView = (lat: number, lon: number, zoom: number) => {
    if (!alive || !ready) return;
    try {
      map.invalidateSize({ animate: false });
      if (!mapIsUsable(map)) return;
      map.setView([lat, lon], zoom, { animate: false });
    } catch {
      /* StrictMode / teardown race */
    }
  };

  const syncFromAdindan = (adindanMap: L.Map) => {
    if (!alive || !ready || active === 'none' || active === 'ortho') return;
    try {
      const c = adindanMap.getCenter();
      const [lon, lat] = adindanToWgs84(c.lng, c.lat);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

      const maxZ = maxAdindanZoomForBasemap(lat, active);
      if (adindanMap.getMaxZoom() !== maxZ) adindanMap.setMaxZoom(maxZ);
      if (adindanMap.getZoom() > maxZ) adindanMap.setZoom(maxZ, { animate: false });

      const zoom = webMercatorZoomForAdindan(adindanMap.getZoom(), lat, basemapMaxZoom(active));
      safeSetView(lat, lon, zoom);
    } catch {
      /* ignore sync races during fitBounds / remount */
    }
  };

  const setActive = (id: BasemapId) => {
    if (!alive) return;
    if (active === 'streets') map.removeLayer(streets);
    if (active === 'satellite') map.removeLayer(satellite);
    active = id;
    const web = id === 'streets' || id === 'satellite' ? id : 'none';
    if (web === 'streets') streets.addTo(map);
    else if (web === 'satellite') satellite.addTo(map);
    container.style.opacity = web === 'none' ? '0' : '0.82';
    try {
      map.invalidateSize({ animate: false });
    } catch {
      /* ignore */
    }
  };

  return {
    syncFromAdindan,
    setActive,
    destroy: () => {
      alive = false;
      ready = false;
      try {
        map.remove();
      } catch {
        /* ignore */
      }
    },
  };
}

export const BASEMAP_SYNC_EVENTS = ['move', 'zoom', 'moveend', 'zoomend'] as const;
