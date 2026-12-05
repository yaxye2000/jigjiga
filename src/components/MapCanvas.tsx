import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  CircleMarker,
  GeoJSON,
  MapContainer,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import { ADINDAN_DEFAULT_VIEW, ADINDAN_METRE_RESOLUTIONS, createAdindanMetreCrs } from '../lib/adindan';
import type { AddressRecord } from '../lib/addressModel';
import {
  BASEMAP_SYNC_EVENTS,
  createBasemapUnderlay,
  type BasemapId,
  type BasemapUnderlayHandle,
} from '../lib/basemapUnderlay';
import {
  DISTRICT_OUTLINE_STYLE,
  SELECTED_PARCEL_STYLE,
  blockStyle,
  parcelImageryStyle,
  roadStyle,
  roadStyleImagery,
  routeStyle,
  zoneStyle,
} from '../lib/symbology';
import {
  ROUTE_ACCESS_DRAW_MAX_M,
  routeOverlayFC,
  type RouteResult,
} from '../lib/routeNetwork';
import {
  districtToLatLngBounds,
  districtsAsFeatureCollection,
  type DistrictBounds,
} from '../lib/districts';
import { DUDAHIDDI } from '../lib/dudahiddi';
import { loadSavedMapView, saveMapView } from '../lib/mapViewStorage';
import {
  loadOrthoManifest,
  loadTileManifest,
  type OrthoTile,
  type TileManifest,
} from '../lib/orthoBasemap';
import { createOrthoMosaicGridLayer } from '../lib/orthoTileLayer';
import { RoadLabels } from './RoadLabels';

/** City-wide overview (full mosaic). */
export const CITY_OVERVIEW_ZOOM = 11;
/** Focus when searching / zooming to a digitised parcel — roof / courtyard scale. */
export const PARCEL_FOCUS_ZOOM = 16;
/** Canvas HQ grid — no ImageOverlay GPU black holes. */
export const ORTHO_MAX_ZOOM = 17;
/** Prebuilt XYZ may go slightly deeper. */
export const TILE_MAX_ZOOM = 17;

export type LayerToggles = {
  landuse: boolean;
  parcels: boolean;
  streets: boolean;
  districts: boolean;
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
  districtFly: DistrictBounds | null;
  districtFlyNonce: number;
  routeResult?: RouteResult | null;
  activeRoute?: 'primary' | 'alternative';
  routeFitNonce?: number;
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

function boundsFromDistrict(d: DistrictBounds): L.LatLngBounds {
  const [[s, w], [n, e]] = districtToLatLngBounds(d);
  return L.latLngBounds([s, w], [n, e]);
}

/** Restore last zoom/pan; otherwise open on Dudahiddi pilot. */
function RestoreOrFitOverview({
  ready,
  maxZoom,
}: {
  mosaic: OrthoTile | null;
  ready: boolean;
  maxZoom: number;
}) {
  const map = useMap();
  const done = useRef(false);

  useEffect(() => {
    const t = window.setTimeout(() => map.invalidateSize(), 50);
    return () => window.clearTimeout(t);
  }, [map]);

  useEffect(() => {
    if (done.current || !ready) return;
    done.current = true;

    const saved = loadSavedMapView();
    if (saved) {
      const zoom = Math.min(Math.max(0, saved.zoom), maxZoom);
      map.setView([saved.lat, saved.lng], zoom, { animate: false });
      map.invalidateSize();
      return;
    }

    const b = L.latLngBounds(
      [DUDAHIDDI.south, DUDAHIDDI.west],
      [DUDAHIDDI.north, DUDAHIDDI.east],
    );
    map.fitBounds(b, {
      padding: [40, 40],
      maxZoom: Math.min(CITY_OVERVIEW_ZOOM + 1, maxZoom),
      animate: false,
    });
    map.invalidateSize();
  }, [map, ready, maxZoom]);

  return null;
}

function PersistMapView({ maxZoom }: { maxZoom: number }) {
  const map = useMap();
  const timer = useRef(0);

  useMapEvents({
    moveend() {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const c = map.getCenter();
        saveMapView({
          lat: c.lat,
          lng: c.lng,
          zoom: Math.min(map.getZoom(), maxZoom),
        });
      }, 200);
    },
    zoomend() {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const c = map.getCenter();
        saveMapView({
          lat: c.lat,
          lng: c.lng,
          zoom: Math.min(map.getZoom(), maxZoom),
        });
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

function FlyToDistrict({
  district,
  flyNonce,
  maxZoom,
}: {
  district: DistrictBounds | null;
  flyNonce: number;
  maxZoom: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (!district || flyNonce < 1) return;
    const b = boundsFromDistrict(district);
    map.fitBounds(b, {
      padding: [40, 40],
      maxZoom: Math.min(CITY_OVERVIEW_ZOOM + 1, maxZoom),
      animate: true,
    });
  }, [map, district, flyNonce, maxZoom]);
  return null;
}

function FitRoute({
  layer,
  nonce,
  maxZoom,
}: {
  layer: GeoJSON.FeatureCollection | null;
  nonce: number;
  maxZoom: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (nonce < 1 || !layer?.features.length) return;
    const b = boundsFromFeatureCollection(layer);
    if (!b?.isValid()) return;
    map.fitBounds(b, {
      padding: [56, 56],
      maxZoom: Math.min(PARCEL_FOCUS_ZOOM, maxZoom),
      animate: true,
    });
  }, [map, layer, nonce, maxZoom]);
  return null;
}

function EnsureOrthoPane() {
  const map = useMap();
  useEffect(() => {
    let pane = map.getPane('orthoPane');
    if (!pane) {
      pane = map.createPane('orthoPane');
    }
    pane.style.zIndex = '350';
    // Neutral empty — never sand/beige over the map.
    pane.style.background = '#2a3544';
  }, [map]);
  return null;
}

/**
 * Prefer prebuilt XYZ; otherwise canvas grid sampling the mosaic.
 * Never use ImageOverlay here — Chromium paints black rectangles at scale.
 */
function OrthoBasemap({
  mosaic,
  tiles,
  tileManifest,
  maxZoom,
}: {
  mosaic: OrthoTile | null;
  tiles: OrthoTile[];
  tileManifest: TileManifest | null;
  maxZoom: number;
}) {
  const map = useMap();
  const layer = mosaic ?? tiles[0] ?? null;

  useEffect(() => {
    if (tileManifest?.available) return;
    if (!layer && !tiles.length) return;
    const grid = createOrthoMosaicGridLayer(layer, tiles, maxZoom);
    grid.addTo(map);
    return () => {
      map.removeLayer(grid);
    };
  }, [map, layer, tiles, tileManifest, maxZoom]);

  if (tileManifest?.available) {
    return (
      <TileLayer
        key={`xyz-${tileManifest.minZoom}-${tileManifest.maxZoom}`}
        url={tileManifest.urlTemplate}
        minZoom={tileManifest.minZoom}
        maxZoom={Math.min(maxZoom, tileManifest.maxZoom)}
        maxNativeZoom={tileManifest.maxZoom}
        opacity={1}
        pane="orthoPane"
        zIndex={1}
        noWrap
        bounds={L.latLngBounds(
          [tileManifest.bounds.south, tileManifest.bounds.west],
          [tileManifest.bounds.north, tileManifest.bounds.east],
        )}
      />
    );
  }

  return null;
}

function BasemapBridge({
  basemap,
  underlay,
  maxZoom,
}: {
  basemap: BasemapId;
  underlay: BasemapUnderlayHandle | null;
  maxZoom: number;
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
      map.getContainer().style.background = '#2a3544';
      map.setMaxZoom(maxZoom);
      if (map.getZoom() > maxZoom) {
        map.setZoom(maxZoom, { animate: false });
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
  }, [map, basemap, underlay, maxZoom]);

  return null;
}

const DISTRICT_FC = districtsAsFeatureCollection();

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
  districtFly,
  districtFlyNonce,
  routeResult = null,
  activeRoute = 'primary',
  routeFitNonce = 0,
  onSelect,
}: Props) {
  const crs = useMemo(() => createAdindanMetreCrs(), []);
  const underlayHostRef = useRef<HTMLDivElement | null>(null);
  const [underlay, setUnderlay] = useState<BasemapUnderlayHandle | null>(null);
  const [orthoTiles, setOrthoTiles] = useState<OrthoTile[]>([]);
  const [orthoMosaic, setOrthoMosaic] = useState<OrthoTile | null>(null);
  const [orthoReady, setOrthoReady] = useState(false);
  const [tileManifest, setTileManifest] = useState<TileManifest | null>(null);

  const imageryMode = basemap === 'ortho' || basemap === 'satellite';
  const routeFC = useMemo(
    () => (routeResult ? routeOverlayFC(routeResult, activeRoute) : null),
    [routeResult, activeRoute],
  );
  const useTiles = Boolean(tileManifest?.available);
  // Prebuilt pyramid tops out at manifest maxZoom; mosaic GridLayer allows deeper zoom.
  const maxZoom = useTiles
    ? Math.min(TILE_MAX_ZOOM, (tileManifest?.maxZoom ?? 12) + 2)
    : ORTHO_MAX_ZOOM;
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
    Promise.all([loadOrthoManifest(), loadTileManifest()])
      .then(([m, tiles]) => {
        if (cancelled) return;
        setOrthoTiles(m.tiles);
        setOrthoMosaic(m.mosaic ?? null);
        setTileManifest(tiles);
        setOrthoReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setOrthoTiles([]);
          setOrthoMosaic(null);
          setTileManifest(null);
          setOrthoReady(true);
        }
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

  // Always read latest address index — GeoJSON onEachFeature would otherwise
  // keep a stale empty closure from the first paint (before search index ready).
  const addressesRef = useRef(addresses);
  addressesRef.current = addresses;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const selectFromFeature = useCallback((feature: GeoJSON.Feature) => {
    const oid = Number(
      feature.properties?.OBJECTID ??
        feature.properties?.RECORD_ID ??
        feature.properties?.OBJECTID_1,
    );
    if (!Number.isFinite(oid)) return;
    const list = addressesRef.current;
    const byOid = list.find((x) => x.objectId === oid);
    if (byOid) {
      onSelectRef.current(byOid.id);
      return;
    }
    // Index still building — match by feature order in digitizedFC.
    const idx = digitizedFC.features.indexOf(feature);
    const byIndex = idx >= 0 ? list.find((x) => x.featureIndex === idx) : undefined;
    if (byIndex) onSelectRef.current(byIndex.id);
  }, [digitizedFC.features]);

  const onEachDigitized = useCallback(
    (feature: GeoJSON.Feature, layer: L.Layer) => {
      layer.on('click', (e: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(e);
        selectFromFeature(feature);
      });
    },
    [selectFromFeature],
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
        maxZoom={maxZoom}
        preferCanvas={false}
        zoomControl
      >
        <EnsureOrthoPane />
        <BasemapBridge basemap={basemap} underlay={underlay} maxZoom={maxZoom} />
        <RestoreOrFitOverview mosaic={orthoMosaic} ready={orthoReady} maxZoom={maxZoom} />
        <PersistMapView maxZoom={maxZoom} />
        <FlyToSelection address={selected} flyNonce={flyNonce} />
        <FlyToPoint point={roadFly} flyNonce={roadFlyNonce} zoom={PARCEL_FOCUS_ZOOM} />
        <FlyToDistrict district={districtFly} flyNonce={districtFlyNonce} maxZoom={maxZoom} />
        <FitRoute layer={routeFC} nonce={routeFitNonce} maxZoom={maxZoom} />

        {basemap === 'ortho' ? (
          <OrthoBasemap
            mosaic={orthoMosaic}
            tiles={orthoTiles}
            tileManifest={tileManifest}
            maxZoom={maxZoom}
          />
        ) : null}

        {layers.landuse && !imageryMode && (
          <GeoJSON data={landuseFC} style={zoneStyle} interactive={false} />
        )}

        {layers.districts && (
          <GeoJSON data={DISTRICT_FC} style={DISTRICT_OUTLINE_STYLE} interactive={false} />
        )}

        {layers.streets && (
          <GeoJSON data={blocksFC} style={blockStyle} interactive={false} />
        )}

        <GeoJSON
          key={`parcels-${digitizedFC.features.length}-${addresses.length ? 'idx' : 'raw'}`}
          data={digitizedFC}
          style={parcelImageryStyle}
          onEachFeature={onEachDigitized}
        />

        {selectedFeature && (
          <GeoJSON
            key={`sel-${selectedId}`}
            data={selectedFeature}
            style={SELECTED_PARCEL_STYLE}
            interactive={false}
          />
        )}

        {layers.streets && (
          <GeoJSON
            data={roadsFC}
            style={imageryMode ? roadStyleImagery : roadStyle}
            interactive={false}
          />
        )}
        {layers.streets && <RoadLabels roadsFC={roadsFC} enabled />}

        {routeFC ? (
          <GeoJSON
            key={`route-${activeRoute}-${routeFitNonce}-${routeFC.features.length}`}
            data={routeFC}
            style={routeStyle}
            interactive={false}
          />
        ) : null}

        {routeResult ? (
          <>
            <CircleMarker
              center={[routeResult.fromPoint[1], routeResult.fromPoint[0]]}
              radius={8}
              pathOptions={{
                color: '#ffffff',
                weight: 2,
                fillColor: '#16a34a',
                fillOpacity: 0.95,
              }}
            />
            <CircleMarker
              center={[routeResult.toPoint[1], routeResult.toPoint[0]]}
              radius={8}
              pathOptions={{
                color: '#ffffff',
                weight: 2,
                fillColor: '#dc2626',
                fillOpacity: 0.95,
              }}
            />
            {routeResult.accessA.distM <= ROUTE_ACCESS_DRAW_MAX_M ? (
              <CircleMarker
                center={[routeResult.accessA.point[1], routeResult.accessA.point[0]]}
                radius={3}
                pathOptions={{
                  color: '#16a34a',
                  weight: 1.5,
                  fillColor: '#bbf7d0',
                  fillOpacity: 0.9,
                }}
              />
            ) : null}
            {routeResult.accessB.distM <= ROUTE_ACCESS_DRAW_MAX_M ? (
              <CircleMarker
                center={[routeResult.accessB.point[1], routeResult.accessB.point[0]]}
                radius={3}
                pathOptions={{
                  color: '#dc2626',
                  weight: 1.5,
                  fillColor: '#fecaca',
                  fillOpacity: 0.9,
                }}
              />
            ) : null}
          </>
        ) : null}

        {selected && (
          <CircleMarker
            center={[selected.lat, selected.lng]}
            radius={7}
            pathOptions={{
              color: '#ffffff',
              weight: 2,
              fillColor: '#38bdf8',
              fillOpacity: 0.85,
            }}
          />
        )}
      </MapContainer>
    </div>
  );
}
