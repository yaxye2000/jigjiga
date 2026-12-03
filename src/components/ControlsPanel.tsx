import type { AddressRecord } from '../lib/addressModel';
import { DISTRICTS, FULL_MOSAIC, type DistrictBounds } from '../lib/districts';
import { t, type Lang } from '../lib/i18n';
import type { RouteResult } from '../lib/routeNetwork';
import { RoutePanel } from './RoutePanel';

type Props = {
  lang: Lang;
  addresses: AddressRecord[];
  selectedId: string | null;
  routeResult: RouteResult | null;
  routeError: string | null;
  activeRoute: 'primary' | 'alternative';
  onActiveRoute: (id: 'primary' | 'alternative') => void;
  onRouteCompute: (fromId: string, toId: string) => void;
  onRouteClear: () => void;
  showRoads: boolean;
  showDistricts: boolean;
  onShowRoads: (v: boolean) => void;
  onShowDistricts: (v: boolean) => void;
  onJumpDistrict: (d: DistrictBounds) => void;
  onExportCsv: () => void;
  onExportGeoJson: () => void;
};

export function ControlsPanel({
  lang,
  addresses,
  selectedId,
  routeResult,
  routeError,
  activeRoute,
  onActiveRoute,
  onRouteCompute,
  onRouteClear,
  showRoads,
  showDistricts,
  onShowRoads,
  onShowDistricts,
  onJumpDistrict,
  onExportCsv,
  onExportGeoJson,
}: Props) {
  return (
    <aside className="panel">
      <div className="ph">{t(lang, 'mapRegistry')}</div>

      <div className="group">
        <b>{t(lang, 'jumpDistrict')}</b>
        <div className="district-grid">
          <button type="button" className="btn" onClick={() => onJumpDistrict(FULL_MOSAIC)}>
            {t(lang, 'fullImagery')}
          </button>
          {DISTRICTS.map((d) => (
            <button key={d.id} type="button" className="btn" onClick={() => onJumpDistrict(d)}>
              {d.label}
            </button>
          ))}
        </div>
      </div>

      <div className="group">
        <b>{t(lang, 'layers')}</b>
        <label>
          <input
            type="checkbox"
            checked={showRoads}
            onChange={(e) => onShowRoads(e.target.checked)}
          />{' '}
          {t(lang, 'roadsBlocks')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={showDistricts}
            onChange={(e) => onShowDistricts(e.target.checked)}
          />{' '}
          {t(lang, 'districtOutlines')}
        </label>
        <div className="legend">
          <div className="legend-item">
            <span className="swatch" style={{ background: '#2563eb', opacity: 0.75 }} />
            {t(lang, 'legendParcels')}
          </div>
          <div className="legend-item">
            <span className="swatch line" style={{ background: '#ffffff' }} />
            {t(lang, 'legendRoads')}
          </div>
          <div className="legend-item">
            <span className="swatch line" style={{ background: '#e2e8f0', borderStyle: 'dashed' }} />
            {t(lang, 'legendBlocks')}
          </div>
          <div className="legend-item">
            <span className="swatch line" style={{ background: '#fdba74' }} />
            {t(lang, 'legendDistrict')}
          </div>
        </div>
      </div>

      <RoutePanel
        lang={lang}
        addresses={addresses}
        selectedId={selectedId}
        routeResult={routeResult}
        routeError={routeError}
        activeRoute={activeRoute}
        onActiveRoute={onActiveRoute}
        onCompute={onRouteCompute}
        onClear={onRouteClear}
      />

      <div className="group">
        <b>{t(lang, 'exportTitle')}</b>
        <button type="button" className="btn" style={{ width: '100%' }} onClick={onExportCsv}>
          {t(lang, 'downloadCsv')}
        </button>
        <button
          type="button"
          className="btn"
          style={{ width: '100%', marginTop: 8 }}
          onClick={onExportGeoJson}
        >
          {t(lang, 'downloadGeoJson')}
        </button>
        <div className="note">{t(lang, 'exportCrsNote')}</div>
      </div>
    </aside>
  );
}
