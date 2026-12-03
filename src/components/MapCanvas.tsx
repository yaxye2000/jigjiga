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
  zoneStyle,
} from '../lib/symbology';
import { RoadLabels } from './RoadLabels';

/** City-wide overview. */
export const CITY_OVERVIEW_ZOOM = 11;
/** Focus when searching / zooming to a digitised parcel. */
export const PARCEL_FOCUS_ZOOM = 16;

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
  effectiveStatus: (a: AddressRecord) => string;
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
    if (done.current) return;
    done.current = true;

    const saved = loadSavedMapView();
    if (saved) {
      map.setView([saved.lat, saved.lng], saved.zoom, { animate: false });
      return;
    }

    const b = boundsFromFeatureCollection(layer);
    if (!b?.isValid()) return;
    map.fitBounds(b, {
      padding: [48, 48],
      maxZoom: 15,
      animate: false,
    });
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

/** Only mount ortho ImageOverlays that intersect the current view (plus margin). */
function VisibleOrthoOverlays({ tiles }: { tiles: OrthoTile[] }) {
  const map = useMap();
  const [visible, setVisible] = useState<OrthoTile[]>([]);

  useEffect(() => {
    if (!tiles.length) {
      setVisible([]);
      return;
    }

    const refresh = () => {
      const b = map.getBounds().pad(0.35);
      const next = tiles.filter((t) => {
        const tb = L.latLngBounds([t.south, t.west], [t.north, t.east]);
        return b.intersects(tb);
      });
      // Prefer Dudahiddi first so the pilot area paints before neighbours.
      next.sort((a, b) => Number(b.id === 'Dudahiddi') - Number(a.id === 'Dudahiddi'));
      setVisible((prev) => {
        if (
          prev.length === next.length &&
          prev.every((t, i) => t.id === next[i]?.id)
        ) {
          return prev;
        }
        return next;
      });
    };

    refresh();
    map.on('moveend zoomend', refresh);
    return () => {
      map.off('moveend zoomend', refresh);
    };
  }, [map, tiles]);

  return (
    <>
      {visible.map((t) => (
        <ImageOverlay
          key={`${t.id}-${t.width ?? 0}x${t.height ?? 0}`}
          url={`${t.url}?v=${t.width ?? 0}x${t.height ?? 0}`}
          bounds={[
            [t.south, t.west],
            [t.north, t.east],
          ]}
          opacity={1}
          zIndex={1}
        />
      ))}
    </>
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
      map.getContainer().style.background = '#c4b79a';
      map.setMaxZoom(ADINDAN_METRE_RESOLUTIONS.length - 1);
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
  effectiveStatus,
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
        maxZoom={ADINDAN_METRE_RESOLUTIONS.length - 1}
        preferCanvas
        zoomControl
      >
        <BasemapBridge basemap={basemap} underlay={underlay} />
        <RestoreOrFitOverview layer={digitizedFC} />
        <PersistMapView />
        <FlyToSelection address={selected} flyNonce={flyNonce} />
        <FlyToPoint point={roadFly} flyNonce={roadFlyNonce} zoom={14} />

        {basemap === 'ortho' ? <VisibleOrthoOverlays tiles={orthoTiles} /> : null}

        {layers.landuse && !imageryMode && (
          <GeoJSON data={landuseFC} style={zoneStyle} interactive={false} />
        )}

        {/* Road-bounded urban blocks (under parcels) */}
        {layers.streets && (
          <GeoJSON data={blocksFC} style={blockStyle} interactive={false} />
        )}

        {/* Only digitised Dudahiddi compounds — not the full detail-plan grid */}
        <GeoJSON
          data={digitizedFC}
          style={parcelImageryStyle}
          onEachFeature={onEachDigitized}
        />

        {selectedFeature && (
          <GeoJSON key={selectedId ?? 'sel'} data={selectedFeature} style={SELECTED_PARCEL_STYLE} />
        )}

        {layers.streets && (
          <GeoJSON data={roadsFC} style={roadStyle} interactive={false} />
        )}
        {layers.streets && <RoadLabels roadsFC={roadsFC} enabled />}

        {selected && (
          <CircleMarker
            center={[selected.lat, selected.lng]}
            radius={8}
            pathOptions={{
              color: '#034ab8',
              weight: 3,
              fillColor:
                effectiveStatus(selected) === 'VERIFIED'
                  ? '#12825c'
                  : effectiveStatus(selected) === 'PENDING'
                    ? '#e6a03f'
                    : '#ce4356',
              fillOpacity: 1,
            }}
          />
        )}
      </MapContainer>
    </div>
  );
}
