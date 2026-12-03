import { DISTRICTS, FULL_MOSAIC, type DistrictBounds } from '../lib/districts';

type Props = {
  matchedCount: number;
  showRoads: boolean;
  showDistricts: boolean;
  onShowRoads: (v: boolean) => void;
  onShowDistricts: (v: boolean) => void;
  onZoomMatched: () => void;
  onJumpDistrict: (d: DistrictBounds) => void;
  onExportCsv: () => void;
  onExportGeoJson: () => void;
};

export function ControlsPanel({
  matchedCount,
  showRoads,
  showDistricts,
  onShowRoads,
  onShowDistricts,
  onZoomMatched,
  onJumpDistrict,
  onExportCsv,
  onExportGeoJson,
}: Props) {
  return (
    <aside className="panel">
      <div className="ph">Map &amp; registry</div>

      <div className="group coverage-banner">
        <b>Coverage (honest)</b>
        <div className="note">
          <b>Imagery:</b> 5 neighborhoods (mosaic).
          <br />
          <b>Registry parcels:</b> Dudahiddi pilot only.
        </div>
      </div>

      <div className="group">
        <b>Jump to district</b>
        <div className="district-grid">
          <button type="button" className="btn" onClick={() => onJumpDistrict(FULL_MOSAIC)}>
            Full imagery
          </button>
          {DISTRICTS.map((d) => (
            <button key={d.id} type="button" className="btn" onClick={() => onJumpDistrict(d)}>
              {d.label}
            </button>
          ))}
        </div>
      </div>

      <div className="group">
        <b>Layers</b>
        <label>
          <input
            type="checkbox"
            checked={showRoads}
            onChange={(e) => onShowRoads(e.target.checked)}
          />{' '}
          Roads &amp; blocks
        </label>
        <label>
          <input
            type="checkbox"
            checked={showDistricts}
            onChange={(e) => onShowDistricts(e.target.checked)}
          />{' '}
          District outlines
        </label>
        <div className="legend">
          <div className="legend-item">
            <span className="swatch" style={{ background: '#3b82f6', opacity: 0.5 }} />
            Matched parcels
          </div>
          <div className="legend-item">
            <span className="swatch line" style={{ background: '#5ec8f0' }} />
            Road centerlines
          </div>
          <div className="legend-item">
            <span className="swatch line" style={{ background: '#0f766e', borderStyle: 'dashed' }} />
            Urban blocks
          </div>
          <div className="legend-item">
            <span className="swatch line" style={{ background: '#b45309' }} />
            District outline
          </div>
        </div>
      </div>

      <div className="group">
        <b>Dudahiddi registry</b>
        <div className="note">
          <b>{matchedCount.toLocaleString()}</b> matched parcels. Search by file number, owner,
          block, or street.
        </div>
        <button type="button" className="btn" style={{ width: '100%' }} onClick={onZoomMatched}>
          Zoom to matched parcels
        </button>
      </div>

      <div className="group">
        <b>Export (planning office)</b>
        <button type="button" className="btn" style={{ width: '100%' }} onClick={onExportCsv}>
          Download CSV
        </button>
        <button
          type="button"
          className="btn"
          style={{ width: '100%', marginTop: 8 }}
          onClick={onExportGeoJson}
        >
          Download GeoJSON
        </button>
        <div className="note">CRS EPSG:20138 · source Dudahid_Matched_Only</div>
      </div>
    </aside>
  );
}
