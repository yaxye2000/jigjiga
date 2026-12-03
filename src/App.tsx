import { useCallback, useEffect, useMemo, useState } from 'react';
import { BootScreen } from './components/BootScreen';
import { ControlsPanel } from './components/ControlsPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { MapCanvas, type LayerToggles } from './components/MapCanvas';
import { SearchBar } from './components/SearchBar';
import { useGisData } from './hooks/useGisData';
import type { AddressRecord } from './lib/addressModel';
import { shortStreetAddress } from './lib/addressModel';
import type { RoadAddress } from './lib/dudahiddiRoadNames';
import { loadSavedSelectedId, saveSelectedId } from './lib/mapViewStorage';

type Mode = 'registry' | 'field' | 'quality' | 'executive';
type Tab = 'overview' | 'spatial' | 'services' | 'history';

export default function App() {
  const { data, error, progress } = useGisData();
  const [mode, setMode] = useState<Mode>('registry');
  const [tab, setTab] = useState<Tab>('overview');
  const [selectedId, setSelectedId] = useState<string | null>(() => loadSavedSelectedId());
  const [filter, setFilter] = useState('ALL');
  const [layers, setLayers] = useState<LayerToggles>({
    landuse: false,
    parcels: false,
    streets: true,
  });
  const [overrides, setOverrides] = useState<Record<string, AddressRecord['status']>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [flyNonce, setFlyNonce] = useState(0);
  const [roadFly, setRoadFly] = useState<{ lat: number; lng: number } | null>(null);
  const [roadFlyNonce, setRoadFlyNonce] = useState(0);

  const effectiveStatus = useCallback(
    (a: AddressRecord) => overrides[a.id] || a.status,
    [overrides],
  );

  const matched = data?.digitizedAddresses ?? [];
  const namedRoads = data?.namedRoads ?? [];
  const parcelCount = matched.length || data?.digitizedFC.features.length || 0;

  const searchable = useMemo(() => {
    if (filter === 'ALL') return matched;
    return matched.filter((a) => effectiveStatus(a) === filter);
  }, [matched, filter, effectiveStatus]);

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
    const verified = matched.filter((a) => effectiveStatus(a) === 'VERIFIED').length;
    const issues = matched.filter((a) => effectiveStatus(a) !== 'VERIFIED').length;
    const withOwner = matched.filter((a) => a.owner).length;
    const blocks = new Set(matched.map((a) => a.blockNo).filter(Boolean)).size;
    return {
      matched: matched.length ? matched.length : parcelCount,
      verified,
      issues,
      withOwner,
      blocks,
    };
  }, [matched, effectiveStatus, parcelCount]);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  }

  function choose(id: string, opts?: { fly?: boolean }) {
    setSelectedId(id);
    setTab(mode === 'field' ? 'spatial' : 'overview');
    if (opts?.fly) setFlyNonce((n) => n + 1);
  }

  function onMode(m: Mode) {
    setMode(m);
    if (m === 'field') setTab('spatial');
    else if (m === 'executive') setTab('overview');
  }

  function inspectIssue() {
    const pool = matched.filter((a) => effectiveStatus(a) !== 'VERIFIED');
    if (!pool.length) return;
    const a = pool[Math.floor(Math.random() * pool.length)];
    choose(a.id, { fly: true });
    onMode('quality');
  }

  function zoomMatched() {
    const a = matched[Math.floor(matched.length / 4)] ?? matched[0];
    if (!a) return;
    choose(a.id, { fly: true });
    showToast(`Matched Dudahiddi parcels · ${matched.length.toLocaleString()}`);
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
    <div className="app">
      <header>
        <div className="logo" aria-hidden>
          ⌖
        </div>
        <div>
          <strong>JIGJIGA ADDRESS INTELLIGENCE</strong>
          <small>Matched Dudahiddi parcels · searchable registry — Somali Region</small>
        </div>
        <div className="right">EPSG:20138 · MATCHED PARCELS · NO REPROJECT</div>
      </header>

      <div className="topnote">
        <b>MATCHED DUDAHIDDI.</b> Map shows your <code>Dudahid_Matched_Only</code> parcels on local
        ortho (Adindan / EPSG:20138). Search by <b>file number</b>, <b>block</b>, <b>owner</b>, or
        street. Parcels inside the same road face share one Block No.
      </div>

      <section className="hero">
        <div>
          <h1>Address Intelligence &amp; Field Verification</h1>
          <span className="sub">
            One permanent address identity → street → access point → building → parcel → services
          </span>
        </div>
        <span className="chip">MATCHED REGISTRY</span>
        <div className="hero-actions">
          {(
            [
              ['registry', 'Address registry'],
              ['field', 'Field verification'],
              ['quality', 'Data quality'],
              ['executive', 'Executive'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" className="btn" onClick={() => onMode(id)}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="metrics" aria-label="Matched parcel metrics">
        <div className="metric">
          <span>MATCHED PARCELS</span>
          <b>{metrics.matched.toLocaleString()}</b>
          <span>Dudahid_Matched_Only</span>
        </div>
        <div className="metric">
          <span>WITH OWNER</span>
          <b>{metrics.withOwner.toLocaleString()}</b>
          <span>Registry name on file</span>
        </div>
        <div className="metric">
          <span>URBAN BLOCKS</span>
          <b>{metrics.blocks.toLocaleString()}</b>
          <span>Road-bounded faces in use</span>
        </div>
        <div className="metric">
          <span>VERIFIED</span>
          <b>{metrics.verified.toLocaleString()}</b>
          <span>Illustrative workflow statuses</span>
        </div>
      </section>

      <div className="workspace">
        <ControlsPanel
          mode={mode}
          filter={filter}
          matchedCount={metrics.matched}
          showRoads={layers.streets}
          onMode={onMode}
          onFilter={setFilter}
          onShowRoads={(v) => setLayers((prev) => ({ ...prev, streets: v }))}
          onInspectIssue={inspectIssue}
          onZoomMatched={zoomMatched}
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
              effectiveStatus={effectiveStatus}
              onSelect={choose}
            />
            <SearchBar
              addresses={searchable}
              roads={namedRoads}
              searchReady={data.searchReady}
              effectiveStatus={effectiveStatus}
              onLocate={(a) => {
                setFilter('ALL');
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
          status={selected ? effectiveStatus(selected) : ''}
          tab={tab}
          mode={mode}
          onTab={setTab}
          onVerify={() => {
            if (!selected) return;
            setOverrides((prev) => ({ ...prev, [selected.id]: 'VERIFIED' }));
            showToast('Field verification simulated. Official approval is still required.');
          }}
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
  );
}
