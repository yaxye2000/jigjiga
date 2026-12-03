import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, GeoJSON, ImageOverlay, MapContainer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { ADINDAN_DEFAULT_VIEW, ADINDAN_METRE_RESOLUTIONS, createAdindanMetreCrs } from '../lib/adindan';
import type { AddressRecord } from '../lib/addressModel';
import {
  BASEMAP_SYNC_EVENTS,
  createBasemapUnderlay,
  type BasemapId,
  type BasemapUnderlayHandle,
} from '../lib/basemapUnderlay';
import { loadSavedMapView, saveMapView } from '../lib/mapViewStorage';
import { loadOrthoManifest, type OrthoTile } from '../lib/orthoBasemap';
import {
  SELECTED_PARCEL_STYLE,
  blockStyle,
  parcelImageryStyle,
  roadStyle,
  roadStyleImagery,
  zoneStyle,
} from '../lib/symbology';
import { RoadLabels } from './RoadLabels';

/** City-wide overview. */
export const CITY_OVERVIEW_ZOOM = 11;
/** Focus when searching / zooming to a digitised parcel. */
export const PARCEL_FOCUS_ZOOM = 11;
/**
 * Ortho ImageOverlays stretched past ~2–3k CSS px often paint black half-tiles
 * in Chromium. Zoom 11 ≈ 4 m/px keeps Dudahiddi under that limit.
 */
export const ORTHO_MAX_ZOOM = 11;

export type LayerToggles = {
  landuse: boolean;
  parcels: boolean;
  streets: boolean;
};

export type { BasemapId };

type Props = {
  roadsFC: GeoJSON.FeatureCollection;
  landuseFC: GeoJSON.FeatureCollection;
  parcelsFC: GeoJSON.FeatureCollection;
  digitizedFC: GeoJSON.FeatureCollection;
  blocksFC: GeoJSON.FeatureCollection;
  addresses: AddressRecord[];
  selectedId: string | null;
  layers: LayerToggles;
  basemap: BasemapId;
  flyNonce: number;
  roadFly: { lat: number; lng: number } | null;
  roadFlyNonce: number;
  onSelect: (id: string) => void;
};

function boundsFromFeatureCollection(fc: GeoJSON.FeatureCollection): L.LatLngBounds | null {
  let minE = Infinity;
  let minN = Infinity;
  let maxE = -Infinity;
  let maxN = -Infinity;

  const visit = (coords: unknown): void => {
    if (!Array.isArray(coords) || coords.length === 0) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      const e = coords[0] as number;
      const n = coords[1] as number;
      minE = Math.min(minE, e);
      maxE = Math.max(maxE, e);
      minN = Math.min(minN, n);
      maxN = Math.max(maxN, n);
      return;
    }
    for (const c of coords as unknown[]) visit(c);
  };

  for (const f of fc.features) {
    const g = f.geometry;
    if (!g || g.type === 'GeometryCollection') continue;
    visit((g as GeoJSON.Geometry & { coordinates: unknown }).coordinates);
  }

  if (!Number.isFinite(minE)) return null;
  return L.latLngBounds([minN, minE], [maxN, maxE]);
}

/** Restore last zoom/pan on refresh; otherwise fit matched parcels once. */
function RestoreOrFitOverview({ layer }: { layer: GeoJSON.FeatureCollection }) {
  const map = useMap();
  const done = useRef(false);

  useEffect(() => {
    // Layout can settle after first paint — keep map sized correctly.
    const t = window.setTimeout(() => map.invalidateSize(), 50);
    return () => window.clearTimeout(t);
  }, [map]);

  useEffect(() => {
    if (done.current) return;
    if (!layer.features.length) return;
    done.current = true;

    const saved = loadSavedMapView();
    if (saved) {
      const zoom = Math.min(Math.max(0, saved.zoom), ORTHO_MAX_ZOOM);
      map.setView([saved.lat, saved.lng], zoom, { animate: false });
      map.invalidateSize();
      return;
    }

    const b = boundsFromFeatureCollection(layer);
    if (!b?.isValid()) return;
    map.fitBounds(b, {
      padding: [48, 48],
      maxZoom: ORTHO_MAX_ZOOM,
      animate: false,
    });
    map.invalidateSize();
  }, [map, layer]);

  return null;
}

/** Keep zoom + centre after refresh. */
function PersistMapView() {
  const map = useMap();
  const timer = useRef(0);

  useMapEvents({
    moveend() {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const c = map.getCenter();
        saveMapView({ lat: c.lat, lng: c.lng, zoom: map.getZoom() });
      }, 200);
    },
    zoomend() {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const c = map.getCenter();
        saveMapView({ lat: c.lat, lng: c.lng, zoom: map.getZoom() });
      }, 200);
    },
  });

  return null;
}

function FlyToSelection({
  address,
  flyNonce,
}: {
  address: AddressRecord | null;
  flyNonce: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (!address || flyNonce < 1) return;
    map.setView([address.lat, address.lng], PARCEL_FOCUS_ZOOM, { animate: true });
  }, [map, address?.id, flyNonce]);
  return null;
}

function FlyToPoint({
  point,
  flyNonce,
  zoom = PARCEL_FOCUS_ZOOM - 1,
}: {
  point: { lat: number; lng: number } | null;
  flyNonce: number;
  zoom?: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (!point || flyNonce < 1) return;
    map.setView([point.lat, point.lng], zoom, { animate: true });
  }, [map, point?.lat, point?.lng, flyNonce, zoom]);
  return null;
}

/** Dedicated pane under vectors so ortho never composites as black over canvas. */
function EnsureOrthoPane() {
  const map = useMap();
  useEffect(() => {
    if (!map.getPane('orthoPane')) {
      const pane = map.createPane('orthoPane');
      pane.style.zIndex = '350';
    }
  }, [map]);
  return null;
}

/**
 * Mount only the best ortho tile for the current view.
 * Stacking several large ImageOverlays makes Chromium paint black rectangles
 * where a broken top tile covers a good one underneath.
 */
function BestOrthoOverlay({ tiles }: { tiles: OrthoTile[] }) {
  const map = useMap();
  const [active, setActive] = useState<OrthoTile | null>(null);

  useEffect(() => {
    if (!tiles.length) {
      setActive(null);
      return;
    }

    const pick = () => {
      const c = map.getCenter();
      const e = c.lng;
      const n = c.lat;
      const containing = tiles.filter(
        (t) => e >= t.west && e <= t.east && n >= t.south && n <= t.north,
      );
      const pool = containing.length ? containing : tiles;
      // Prefer Dudahiddi (matched-parcel pilot), then largest coverage.
      pool.sort((a, b) => {
        if (a.id === 'Dudahiddi') return -1;
        if (b.id === 'Dudahiddi') return 1;
        const aa = (a.east - a.west) * (a.north - a.south);
        const bb = (b.east - b.west) * (b.north - b.south);
        return bb - aa;
      });
      const next = pool[0] ?? null;
      setActive((prev) => (prev?.id === next?.id ? prev : next));
    };

    pick();
    map.on('moveend zoomend', pick);
    return () => {
      map.off('moveend zoomend', pick);
    };
  }, [map, tiles]);

  if (!active) return null;
  return (
    <ImageOverlay
      key={`${active.id}-${active.width ?? 0}x${active.height ?? 0}`}
      url={`${active.url}?v=${active.width ?? 0}x${active.height ?? 0}`}
      bounds={[
        [active.south, active.west],
        [active.north, active.east],
      ]}
      opacity={1}
      zIndex={1}
      pane="orthoPane"
    />
  );
}

function BasemapBridge({
  basemap,
  underlay,
}: {
  basemap: BasemapId;
  underlay: BasemapUnderlayHandle | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (!underlay) return;
    let cancelled = false;
    let raf = 0;

    underlay.setActive(basemap);
    if (basemap === 'none') {
      map.getContainer().style.background = '#dfe7df';
      map.setMaxZoom(ADINDAN_METRE_RESOLUTIONS.length - 1);
    } else if (basemap === 'ortho') {
      // Sand backdrop while imagery loads — never leave a black hole.
      map.getContainer().style.background = '#d6c7a8';
      map.setMaxZoom(ORTHO_MAX_ZOOM);
      if (map.getZoom() > ORTHO_MAX_ZOOM) {
        map.setZoom(ORTHO_MAX_ZOOM, { animate: false });
      }
    } else {
      map.getContainer().style.background = 'transparent';
    }

    const sync = () => {
      if (cancelled) return;
      underlay.syncFromAdindan(map);
    };
    for (const ev of BASEMAP_SYNC_EVENTS) map.on(ev, sync);

    raf = requestAnimationFrame(() => {
      if (cancelled) return;
      sync();
      raf = requestAnimationFrame(sync);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      for (const ev of BASEMAP_SYNC_EVENTS) map.off(ev, sync);
    };
  }, [map, basemap, underlay]);

  return null;
}

export function MapCanvas({
  roadsFC,
  landuseFC,
  parcelsFC: _parcelsFC,
  digitizedFC,
  blocksFC,
  addresses,
  selectedId,
  layers,
  basemap,
  flyNonce,
  roadFly,
  roadFlyNonce,
  onSelect,
}: Props) {
  const crs = useMemo(() => createAdindanMetreCrs(), []);
  const underlayHostRef = useRef<HTMLDivElement | null>(null);
  const [underlay, setUnderlay] = useState<BasemapUnderlayHandle | null>(null);
  const [orthoTiles, setOrthoTiles] = useState<OrthoTile[]>([]);

  const imageryMode = basemap === 'ortho' || basemap === 'satellite';
  const initialView = useMemo(() => loadSavedMapView(), []);

  useLayoutEffect(() => {
    const host = underlayHostRef.current;
    if (!host) return;
    const handle = createBasemapUnderlay(host);
    setUnderlay(handle);
    return () => {
      handle.destroy();
      setUnderlay(null);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadOrthoManifest()
      .then((m) => {
        if (!cancelled) setOrthoTiles(m.tiles);
      })
      .catch(() => {
        if (!cancelled) setOrthoTiles([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = addresses.find((a) => a.id === selectedId) ?? null;
  const selectedFeature =
    selected && digitizedFC.features[selected.featureIndex]
      ? ({
          type: 'FeatureCollection',
          features: [digitizedFC.features[selected.featureIndex]],
        } as GeoJSON.FeatureCollection)
      : null;

  const onEachDigitized = useCallback(
    (feature: GeoJSON.Feature, layer: L.Layer) => {
      // No floating popup labels — parcel details stay in the inspector panel.
      layer.on('click', () => {
        const oid = Number(
          feature.properties?.OBJECTID ??
            feature.properties?.RECORD_ID ??
            feature.properties?.OBJECTID_1,
        );
        const a = addresses.find((x) => x.objectId === oid);
        if (a) onSelect(a.id);
      });
    },
    [addresses, onSelect],
  );

  return (
    <div className="map-stack">
      <div className="basemap-underlay" ref={underlayHostRef} aria-hidden />
      <MapContainer
        className="leaflet-map"
        crs={crs}
        center={initialView ? [initialView.lat, initialView.lng] : ADINDAN_DEFAULT_VIEW}
        zoom={initialView?.zoom ?? CITY_OVERVIEW_ZOOM}
        minZoom={0}
        maxZoom={ORTHO_MAX_ZOOM}
        // SVG overlays (not Canvas): Canvas-over-ImageOverlay paints black holes in Chromium.
        preferCanvas={false}
        zoomControl
      >
        <EnsureOrthoPane />
        <BasemapBridge basemap={basemap} underlay={underlay} />
        <RestoreOrFitOverview layer={digitizedFC} />
        <PersistMapView />
        <FlyToSelection address={selected} flyNonce={flyNonce} />
        <FlyToPoint point={roadFly} flyNonce={roadFlyNonce} zoom={PARCEL_FOCUS_ZOOM} />

        {basemap === 'ortho' ? <BestOrthoOverlay tiles={orthoTiles} /> : null}

        {layers.landuse && !imageryMode && (
          <GeoJSON data={landuseFC} style={zoneStyle} interactive={false} />
        )}

        {/* Road-bounded urban blocks (under parcels) */}
        {layers.streets && (
          <GeoJSON data={blocksFC} style={blockStyle} interactive={false} />
        )}

        {/* Only digitised Dudahiddi compounds — not the full detail-plan grid */}
        <GeoJSON
          key={`parcels-${digitizedFC.features.length}`}
          data={digitizedFC}
          style={parcelImageryStyle}
          onEachFeature={onEachDigitized}
        />

        {selectedFeature && (
          <GeoJSON key={selectedId ?? 'sel'} data={selectedFeature} style={SELECTED_PARCEL_STYLE} />
        )}

        {layers.streets && (
          <GeoJSON
            data={roadsFC}
            style={imageryMode ? roadStyleImagery : roadStyle}
            interactive={false}
          />
        )}
        {layers.streets && <RoadLabels roadsFC={roadsFC} enabled />}

        {selected && (
          <CircleMarker
            center={[selected.lat, selected.lng]}
            radius={8}
            pathOptions={{
              color: '#034ab8',
              weight: 3,
              fillColor: '#2563eb',
              fillOpacity: 1,
            }}
          />
        )}
      </MapContainer>
    </div>
  );
}
