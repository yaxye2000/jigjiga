import { useEffect, useMemo, useState } from 'react';
import { AccessGate } from './components/AccessGate';
import { BootScreen } from './components/BootScreen';
import { ControlsPanel } from './components/ControlsPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { MapCanvas, type LayerToggles } from './components/MapCanvas';
import { SearchBar } from './components/SearchBar';
import { useGisData } from './hooks/useGisData';
import type { AddressRecord } from './lib/addressModel';
import { shortStreetAddress } from './lib/addressModel';
import type { DistrictBounds } from './lib/districts';
import type { RoadAddress } from './lib/dudahiddiRoadNames';
import { exportAddressesCsv, exportAddressesGeoJson } from './lib/exportRegistry';
import { loadSavedSelectedId, saveSelectedId } from './lib/mapViewStorage';
import { activeNeighborhoods, registryCoverageNote } from './lib/neighborhoodRegistry';

type Tab = 'overview' | 'spatial' | 'services' | 'history';

export default function App() {
  const { data, error, progress } = useGisData();
  const [tab, setTab] = useState<Tab>('overview');
  const [selectedId, setSelectedId] = useState<string | null>(() => loadSavedSelectedId());
  const [layers, setLayers] = useState<LayerToggles>({
    landuse: false,
    parcels: true,
    streets: true,
    districts: true,
  });
  const [toast, setToast] = useState<string | null>(null);
  const [flyNonce, setFlyNonce] = useState(0);
  const [roadFly, setRoadFly] = useState<{ lat: number; lng: number } | null>(null);
  const [roadFlyNonce, setRoadFlyNonce] = useState(0);
  const [districtFly, setDistrictFly] = useState<DistrictBounds | null>(null);
  const [districtFlyNonce, setDistrictFlyNonce] = useState(0);
  const [fitMatchedNonce, setFitMatchedNonce] = useState(0);

  const matched = data?.digitizedAddresses ?? [];
  const namedRoads = data?.namedRoads ?? [];
  const parcelCount = matched.length || data?.digitizedFC.features.length || 0;
  const neighborhoods = activeNeighborhoods();

  useEffect(() => {
    if (!data) return;
    if (selectedId && data.digitizedAddresses.some((a) => a.id === selectedId)) return;
    const saved = loadSavedSelectedId();
    const fromSaved = saved
      ? data.digitizedAddresses.find((a) => a.id === saved)
      : undefined;
    const seed = fromSaved ?? data.digitizedAddresses[0];
    if (seed) setSelectedId(seed.id);
  }, [data, selectedId]);

  useEffect(() => {
    saveSelectedId(selectedId);
  }, [selectedId]);

  const selected = useMemo(
    () => matched.find((a) => a.id === selectedId) ?? null,
    [matched, selectedId],
  );

  const metrics = useMemo(() => {
    const withOwner = matched.filter((a) => a.owner).length;
    const blocks = new Set(matched.map((a) => a.blockNo).filter(Boolean)).size;
    return {
      matched: matched.length ? matched.length : parcelCount,
      withOwner,
      blocks,
      neighborhoods: neighborhoods.length,
    };
  }, [matched, parcelCount, neighborhoods.length]);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  }

  function choose(id: string, opts?: { fly?: boolean }) {
    setSelectedId(id);
    setTab('overview');
    if (opts?.fly) setFlyNonce((n) => n + 1);
  }

  function zoomMatched() {
    setFitMatchedNonce((n) => n + 1);
    showToast(`Matched Dudahiddi parcels · ${metrics.matched.toLocaleString()}`);
  }

  function jumpDistrict(d: DistrictBounds) {
    setDistrictFly(d);
    setDistrictFlyNonce((n) => n + 1);
    showToast(`Imagery · ${d.label}`);
  }

  function zoomRoad(road: RoadAddress | string) {
    const r =
      typeof road === 'string'
        ? namedRoads.find((x) => x.name.toLowerCase() === road.toLowerCase())
        : road;
    if (!r) {
      showToast(`Road not found: ${typeof road === 'string' ? road : road.name}`);
      return;
    }
    setRoadFly({ lat: r.lat, lng: r.lng });
    setRoadFlyNonce((n) => n + 1);
    setLayers((prev) => ({ ...prev, streets: true }));
    showToast(`Road · ${r.name}`);
  }

  if (!data) {
    return <BootScreen progress={progress} error={error} />;
  }

  return (
    <AccessGate>
      <div className="app">
        <header>
          <div className="logo" aria-hidden>
            ⌖
          </div>
          <div>
            <strong>JIGJIGA ADDRESS INTELLIGENCE</strong>
            <small>
              Imagery: 5 neighborhoods · Registry: Dudahiddi pilot — Somali Region
            </small>
          </div>
          <div className="right">EPSG:20138 · MATCHED · NO REPROJECT</div>
        </header>

        <div className="topbar">
          <div className="metrics metrics-inline" aria-label="Registry metrics">
            <div className="metric">
              <span>PARCELS</span>
              <b>{metrics.matched.toLocaleString()}</b>
            </div>
            <div className="metric">
              <span>OWNERS</span>
              <b>{metrics.withOwner.toLocaleString()}</b>
            </div>
            <div className="metric">
              <span>BLOCKS</span>
              <b>{metrics.blocks.toLocaleString()}</b>
            </div>
            <div className="metric">
              <span>REGISTRY</span>
              <b>{metrics.neighborhoods}</b>
            </div>
          </div>
          <p className="topbar-hint">{registryCoverageNote()}</p>
        </div>

        <div className="workspace">
          <ControlsPanel
            matchedCount={metrics.matched}
            showRoads={layers.streets}
            showDistricts={layers.districts}
            onShowRoads={(v) => setLayers((prev) => ({ ...prev, streets: v }))}
            onShowDistricts={(v) => setLayers((prev) => ({ ...prev, districts: v }))}
            onZoomMatched={zoomMatched}
            onJumpDistrict={jumpDistrict}
            onExportCsv={() => {
              exportAddressesCsv(matched);
              showToast('CSV export downloaded');
            }}
            onExportGeoJson={() => {
              exportAddressesGeoJson(matched, data.digitizedFC);
              showToast('GeoJSON export downloaded');
            }}
          />

          <main className="panel map-panel">
            <div className="map-shell">
              <MapCanvas
                roadsFC={data.roadsFC}
                landuseFC={data.landuseFC}
                parcelsFC={data.parcelsFC}
                digitizedFC={data.digitizedFC}
                blocksFC={data.blocksFC}
                addresses={matched}
                selectedId={selectedId}
                layers={layers}
                basemap="ortho"
                flyNonce={flyNonce}
                roadFly={roadFly}
                roadFlyNonce={roadFlyNonce}
                districtFly={districtFly}
                districtFlyNonce={districtFlyNonce}
                fitMatchedNonce={fitMatchedNonce}
                onSelect={choose}
              />
              <SearchBar
                addresses={matched}
                roads={namedRoads}
                searchReady={data.searchReady}
                effectiveStatus={(a: AddressRecord) => a.status}
                onLocate={(a) => {
                  choose(a.id, { fly: true });
                  showToast(
                    `Found ${shortStreetAddress(a)}${a.fileNo ? ` · File ${a.fileNo}` : ''}${
                      a.owner ? ` · ${a.owner}` : ''
                    }`,
                  );
                }}
                onLocateRoad={(r) => zoomRoad(r)}
              />
            </div>
          </main>

          <InspectorPanel
            address={selected}
            status={selected?.status ?? ''}
            tab={tab}
            onTab={setTab}
            onZoom={() => {
              if (!selected) return;
              choose(selected.id, { fly: true });
              showToast(`Focused on ${shortStreetAddress(selected)}`);
            }}
          />
        </div>

        {!data.searchReady ? (
          <div id="toast" role="status">
            {progress.label}
          </div>
        ) : toast ? (
          <div id="toast" role="status">
            {toast}
          </div>
        ) : null}
      </div>
    </AccessGate>
  );
}
