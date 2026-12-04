import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { BootScreen } from './components/BootScreen';
import { ControlsPanel } from './components/ControlsPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { LanguageSelect } from './components/LanguageSelect';
import { MapCanvas, type LayerToggles } from './components/MapCanvas';
import { SearchBar } from './components/SearchBar';
import { useGisData } from './hooks/useGisData';
import type { AddressRecord } from './lib/addressModel';
import { shortStreetAddress } from './lib/addressModel';
import {
  buildDemoBuildings,
  selectDemoParcelIds,
  type DemoBuilding,
  type UnitRecord,
} from './lib/buildingModel';
import type { DistrictBounds } from './lib/districts';
import type { RoadAddress } from './lib/dudahiddiRoadNames';
import { exportAddressesCsv, exportAddressesGeoJson } from './lib/exportRegistry';
import { loadLang, saveLang, t, type Lang } from './lib/i18n';
import { loadSavedSelectedId, saveSelectedId } from './lib/mapViewStorage';
import { activeNeighborhoods } from './lib/neighborhoodRegistry';
import {
  buildRouteNetwork,
  type RouteResult,
} from './lib/routeNetwork';

type Tab = 'overview' | 'spatial' | 'services' | 'history';

/** Three.js explorer is code-split so the main bundle stays small. */
const BuildingExplorer = lazy(() => import('./components/BuildingExplorer'));

export default function App() {
  const { data, error, progress } = useGisData();
  const [lang, setLang] = useState<Lang>(() => loadLang());
  const [tab, setTab] = useState<Tab>('overview');
  const [selectedId, setSelectedId] = useState<string | null>(() => loadSavedSelectedId());
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [layers, setLayers] = useState<LayerToggles>({
    landuse: false,
    parcels: true,
    streets: true,
    districts: false,
  });
  const [toast, setToast] = useState<string | null>(null);
  const [flyNonce, setFlyNonce] = useState(0);
  const [roadFly, setRoadFly] = useState<{ lat: number; lng: number } | null>(null);
  const [roadFlyNonce, setRoadFlyNonce] = useState(0);
  const [districtFly, setDistrictFly] = useState<DistrictBounds | null>(null);
  const [districtFlyNonce, setDistrictFlyNonce] = useState(0);
  const [inspectorFocusNonce, setInspectorFocusNonce] = useState(0);
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<'primary' | 'alternative'>('primary');
  const [routeFitNonce, setRouteFitNonce] = useState(0);

  const matched = data?.digitizedAddresses ?? [];
  const namedRoads = data?.namedRoads ?? [];
  const parcelCount = matched.length || data?.digitizedFC.features.length || 0;
  const neighborhoods = activeNeighborhoods();

  const routeNetwork = useMemo(
    () => (data?.roads?.length ? buildRouteNetwork(data.roads) : null),
    [data?.roads],
  );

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

  /** DEMO buildings (1,500 parcels, 3–5 floors). Built once search is ready. */
  const demoBuildings = useMemo(() => {
    const parcels = data?.digitizedAddresses ?? [];
    if (!data?.searchReady || !parcels.length) return new Map<string, DemoBuilding>();
    const selectedIds = selectDemoParcelIds(parcels);
    return buildDemoBuildings(parcels, selectedIds);
  }, [data?.digitizedAddresses, data?.searchReady]);

  const selectedBuilding = selected ? demoBuildings.get(selected.id) ?? null : null;
  const parcelById = useMemo(() => new Map(matched.map((a) => [a.id, a] as const)), [matched]);
  const getFootprint = useCallback(
    (a: AddressRecord) => data?.digitizedFC.features[a.featureIndex]?.geometry ?? null,
    [data],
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

  function onLangChange(next: Lang) {
    setLang(next);
    saveLang(next);
  }

  function choose(id: string, opts?: { fly?: boolean }) {
    setSelectedId(id);
    setSelectedUnitId(null);
    setTab('overview');
    setInspectorFocusNonce((n) => n + 1);
    if (opts?.fly) setFlyNonce((n) => n + 1);
  }

  /** Open a building and highlight one of its floor units. */
  function chooseUnit(parcel: AddressRecord, unit: UnitRecord) {
    choose(parcel.id, { fly: true });
    setSelectedUnitId(unit.id);
  }

  function jumpDistrict(d: DistrictBounds) {
    setDistrictFly(d);
    setDistrictFlyNonce((n) => n + 1);
    showToast(t(lang, 'toastImagery', { name: d.label }));
  }

  function zoomRoad(road: RoadAddress | string) {
    const r =
      typeof road === 'string'
        ? namedRoads.find((x) => x.name.toLowerCase() === road.toLowerCase())
        : road;
    if (!r) {
      showToast(
        t(lang, 'toastRoadMissing', {
          name: typeof road === 'string' ? road : road.name,
        }),
      );
      return;
    }
    setRoadFly({ lat: r.lat, lng: r.lng });
    setRoadFlyNonce((n) => n + 1);
    setLayers((prev) => ({ ...prev, streets: true }));
    showToast(t(lang, 'toastRoad', { name: r.name }));
  }

  function computeRoute(fromId: string, toId: string) {
    if (fromId === toId) {
      const msg = t(lang, 'toastRouteSame');
      setRouteResult(null);
      setRouteError(msg);
      showToast(msg);
      return;
    }
    if (!routeNetwork) {
      const msg = t(lang, 'toastRouteFail');
      setRouteResult(null);
      setRouteError(msg);
      showToast(msg);
      return;
    }
    const from = matched.find((a) => a.id === fromId);
    const to = matched.find((a) => a.id === toId);
    if (!from || !to || !data) {
      const msg = t(lang, 'toastRouteFail');
      setRouteResult(null);
      setRouteError(msg);
      showToast(msg);
      return;
    }
    const findParcelGeom = (a: AddressRecord) => {
      const byOid = data.digitizedFC.features.find((f) => {
        const oid = Number(
          f.properties?.OBJECTID ?? f.properties?.OBJECTID_1 ?? f.properties?.RECORD_ID,
        );
        return oid === a.objectId;
      });
      return (byOid ?? data.digitizedFC.features[a.featureIndex])?.geometry;
    };
    // Adjacent gates (up to ~48 m) → centerline path; tries alternate nearby streets if needed.
    const result = routeNetwork.routeParcels(
      findParcelGeom(from),
      findParcelGeom(to),
      { easting: from.lng, northing: from.lat },
      { easting: to.lng, northing: to.lat },
    );
    if (!result) {
      const msg = t(lang, 'toastRouteFail');
      setRouteResult(null);
      setRouteError(msg);
      showToast(msg);
      return;
    }
    setRouteError(null);
    setRouteResult(result);
    setActiveRoute('primary');
    setRouteFitNonce((n) => n + 1);
    setLayers((prev) => ({ ...prev, streets: true, parcels: true }));
    showToast(
      t(lang, 'toastRouteOk', {
        m: Math.round(result.distanceM).toLocaleString(),
        walk: String(result.walkMin),
        drive: String(result.driveMin),
      }),
    );
  }

  function clearRoute() {
    setRouteResult(null);
    setRouteError(null);
    setActiveRoute('primary');
  }

  if (!data) {
    return (
      <BootScreen
        lang={lang}
        onLangChange={onLangChange}
        progress={progress}
        error={error}
      />
    );
  }

  return (
    <div className="app">
      <header>
        <div className="logo" aria-hidden>
          ⌖
        </div>
        <div>
          <strong>{t(lang, 'appTitle')}</strong>
          <small>{t(lang, 'appSubtitle')}</small>
        </div>
        <div className="header-tools">
          <LanguageSelect
            lang={lang}
            onChange={onLangChange}
            label={t(lang, 'language')}
          />
          <div className="right">{t(lang, 'headerBadge')}</div>
        </div>
      </header>

      <div className="topbar">
        <div className="metrics metrics-inline" aria-label="Registry metrics">
          <div className="metric">
            <span>{t(lang, 'metricParcels')}</span>
            <b>{metrics.matched.toLocaleString()}</b>
          </div>
          <div className="metric">
            <span>{t(lang, 'metricOwners')}</span>
            <b>{metrics.withOwner.toLocaleString()}</b>
          </div>
          <div className="metric">
            <span>{t(lang, 'metricBlocks')}</span>
            <b>{metrics.blocks.toLocaleString()}</b>
          </div>
          <div className="metric">
            <span>{t(lang, 'metricRegistry')}</span>
            <b>{metrics.neighborhoods}</b>
          </div>
        </div>
        <p className="topbar-hint">{t(lang, 'coverageNote')}</p>
        <button
          type="button"
          className="btn primary explore-3d"
          disabled={!selectedBuilding}
          onClick={() => selectedBuilding && setExplorerOpen(true)}
        >
          {t(lang, 'exploreButton')}
        </button>
      </div>

      <div className="workspace">
        <ControlsPanel
          lang={lang}
          addresses={matched}
          selectedId={selectedId}
          routeResult={routeResult}
          routeError={routeError}
          activeRoute={activeRoute}
          onActiveRoute={setActiveRoute}
          onRouteCompute={computeRoute}
          onRouteClear={clearRoute}
          showRoads={layers.streets}
          showDistricts={layers.districts}
          onShowRoads={(v) => setLayers((prev) => ({ ...prev, streets: v }))}
          onShowDistricts={(v) => setLayers((prev) => ({ ...prev, districts: v }))}
          onJumpDistrict={jumpDistrict}
          onExportCsv={() => {
            exportAddressesCsv(matched);
            showToast(t(lang, 'toastCsv'));
          }}
          onExportGeoJson={() => {
            exportAddressesGeoJson(matched, data.digitizedFC);
            showToast(t(lang, 'toastGeoJson'));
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
              routeResult={routeResult}
              activeRoute={activeRoute}
              routeFitNonce={routeFitNonce}
              onSelect={choose}
            />
            <SearchBar
              lang={lang}
              addresses={matched}
              roads={namedRoads}
              buildings={demoBuildings}
              searchReady={data.searchReady}
              effectiveStatus={(a: AddressRecord) => a.status}
              onLocate={(a) => {
                choose(a.id, { fly: true });
                const bits = [
                  shortStreetAddress(a),
                  a.fileNo ? `File ${a.fileNo}` : '',
                  a.owner || '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                showToast(t(lang, 'toastFound', { addr: bits }));
              }}
              onSelectUnit={(a, u) => {
                chooseUnit(a, u);
                showToast(t(lang, 'toastFound', { addr: u.address }));
              }}
              onLocateRoad={(r) => zoomRoad(r)}
            />
          </div>
        </main>

        <InspectorPanel
          lang={lang}
          address={selected}
          status={selected?.status ?? ''}
          tab={tab}
          onTab={setTab}
          focusNonce={inspectorFocusNonce}
          onZoom={() => {
            if (!selected) return;
            choose(selected.id, { fly: true });
            showToast(
              t(lang, 'toastFocused', { addr: shortStreetAddress(selected) }),
            );
          }}
        />
      </div>

      {explorerOpen ? (
        <Suspense fallback={null}>
          <BuildingExplorer
            lang={lang}
            buildings={demoBuildings}
            parcelById={parcelById}
            getFootprint={getFootprint}
            initialParcelId={selectedId}
            initialUnitId={selectedUnitId}
            focusedParcelId={selectedBuilding?.parcelId ?? null}
            onClose={() => setExplorerOpen(false)}
            onLocate={(a, u) => {
              setExplorerOpen(false);
              chooseUnit(a, u);
              showToast(t(lang, 'toastFound', { addr: u.address }));
            }}
          />
        </Suspense>
      ) : null}

      {toast ? (
        <div id="toast" role="status">
          {toast}
        </div>
      ) : !data.searchReady ? (
        <div id="toast" role="status">
          {progress.label}
        </div>
      ) : null}
    </div>
  );
}
