import { ROAD_COLORS } from '../lib/symbology';

type Mode = 'registry' | 'field' | 'quality' | 'executive';

type Props = {
  mode: Mode;
  filter: string;
  matchedCount: number;
  showRoads: boolean;
  onMode: (m: Mode) => void;
  onFilter: (v: string) => void;
  onShowRoads: (v: boolean) => void;
  onInspectIssue: () => void;
  onZoomMatched: () => void;
};

export function ControlsPanel({
  mode,
  filter,
  matchedCount,
  showRoads,
  onMode,
  onFilter,
  onShowRoads,
  onInspectIssue,
  onZoomMatched,
}: Props) {
  return (
    <aside className="panel">
      <div className="ph">GIS / Registry controls</div>

      <div className="group">
        <b>Operational mode</b>
        <label>
          <select value={mode} onChange={(e) => onMode(e.target.value as Mode)}>
            <option value="registry">Authoritative registry</option>
            <option value="field">Field inspection workflow</option>
            <option value="quality">Address quality assurance</option>
            <option value="executive">Executive coverage</option>
          </select>
        </label>
      </div>

      <div className="group">
        <b>Basemap</b>
        <div className="note">
          <b>Local ortho</b> — full mosaic: Dudahiddi, Qoordheere, Laaca, Garabcase,
          Kaaraamardha (EPSG:20138).
        </div>
      </div>

      <div className="group">
        <b>Dudahiddi roads</b>
        <label>
          <input
            type="checkbox"
            checked={showRoads}
            onChange={(e) => onShowRoads(e.target.checked)}
          />{' '}
          Show centerline roads
        </label>
        <div className="note">
          Road names are drawn <b>on the centerline</b>. Zoom in to read them. Search also finds
          roads (e.g. Wadada Weyn).
        </div>
        <div className="legend">
          <b className="legend-title">Other Road_Hiera</b>
          {Object.entries(ROAD_COLORS).map(([k, c]) => (
            <div className="legend-item" key={k}>
              <span className="swatch line" style={{ background: c }} />
              {k}
            </div>
          ))}
        </div>
      </div>

      <div className="group">
        <b>Matched Dudahiddi parcels</b>
        <div className="note">
          <b>{matchedCount.toLocaleString()}</b> parcels from{' '}
          <code>Dudahid_Matched_Only</code>. Search by file number, owner, or road name.
        </div>
        <button type="button" className="btn" style={{ width: '100%' }} onClick={onZoomMatched}>
          Zoom to matched parcels
        </button>
      </div>

      <div className="group">
        <b>Filter addresses</b>
        <label>
          <select value={filter} onChange={(e) => onFilter(e.target.value)}>
            <option value="ALL">All statuses</option>
            <option value="VERIFIED">Verified</option>
            <option value="PENDING">Pending</option>
            <option value="FLAGGED">Flagged</option>
          </select>
        </label>
        <button type="button" className="btn" style={{ width: '100%' }} onClick={onInspectIssue}>
          Inspect a data-quality issue
        </button>
      </div>
    </aside>
  );
}
