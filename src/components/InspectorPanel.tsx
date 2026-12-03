import type { AddressRecord } from '../lib/addressModel';
import { serviceLinkStatus, shortStreetAddress } from '../lib/addressModel';

type Tab = 'overview' | 'spatial' | 'services' | 'history';

type Props = {
  address: AddressRecord | null;
  status: string;
  tab: Tab;
  onTab: (t: Tab) => void;
  onZoom: () => void;
};

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="data-row">
      <span>{k}</span>
      <span>{v}</span>
    </div>
  );
}

export function InspectorPanel({ address, status, tab, onTab, onZoom }: Props) {
  return (
    <aside className="panel detail-panel">
      <div className="ph">Parcel identity</div>
      <div className="tabs" role="tablist">
        {(
          [
            ['overview', 'Identity'],
            ['spatial', 'Spatial'],
            ['services', 'Services'],
            ['history', 'Source'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'active' : ''}
            onClick={() => onTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="detail">
        {!address ? (
          <p className="sub">
            Select a matched Dudahiddi parcel on the map, or search by file number / owner.
          </p>
        ) : (
          <>
            <div className="detail-head">
              <b>{shortStreetAddress(address)}</b>
              <span className={`status ${status}`}>{status}</span>
            </div>
            <p className="sub">
              {address.matched
                ? 'Matched Dudahiddi registry parcel · searchable address'
                : 'Not in matched registry extract'}
            </p>

            {tab === 'overview' && (
              <>
                <Row k="1. City" v={address.city} />
                <Row k="2. Subcity" v={address.commune} />
                <Row k="3. Street Name" v={address.street} />
                <Row k="4. Block No" v={address.blockNo || '—'} />
                <Row k="5. Unique Parcel ID" v={address.upi} />
                <Row k="6. Owner" v={address.owner || '—'} />
                <Row k="7. Phone" v={address.phone || '—'} />
                <Row k="8. Land Use" v={address.zone} />
                <div className="note">
                  Search: <b>{address.fileNo || address.siteNo}</b>
                  {address.blockNo ? (
                    <>
                      {' '}
                      · block <b>{address.blockNo}</b>
                    </>
                  ) : null}
                </div>
                <button type="button" className="btn primary" onClick={() => onTab('spatial')}>
                  Inspect geometry →
                </button>
              </>
            )}

            {tab === 'spatial' && (
              <>
                <Row k="CRS" v="Adindan / UTM 38N (EPSG:20138)" />
                <Row k="Centroid — easting (m)" v={address.lng.toFixed(2)} />
                <Row k="Centroid — northing (m)" v={address.lat.toFixed(2)} />
                <Row k="Street association" v={address.streetId || '—'} />
                <Row k="Urban block" v={address.blockNo || 'Outside road face'} />
                <Row k="Source land use" v={address.detailLan || '—'} />
                <Row
                  k="Shape area (m²)"
                  v={address.shapeArea != null ? address.shapeArea.toFixed(1) : '—'}
                />
                <div className="note warning">
                  Geometries are native Adindan metres from Dudahid_Matched_Only — not reprojected.
                </div>
              </>
            )}

            {tab === 'services' && (
              <>
                <Row k="Join key — parcel UPI" v={address.upi} />
                <Row k="1. Property tax" v={serviceLinkStatus()} />
                <Row k="2. Building permit" v={serviceLinkStatus()} />
                <Row k="3. Water service" v={serviceLinkStatus()} />
                <Row k="4. Waste collection" v={serviceLinkStatus()} />
                <div className="note warning">
                  Civic systems are not connected in this build. No simulated link statuses.
                </div>
              </>
            )}

            {tab === 'history' && (
              <div className="timeline">
                <div>
                  <b>Matched registry record</b>
                  <div className="sub">RECORD_ID {address.objectId}</div>
                </div>
                <div>
                  <b>Source layer</b>
                  <div className="sub">Dudahid_Matched_Only · EPSG:20138</div>
                </div>
                <div>
                  <b>Owner on file</b>
                  <div className="sub">{address.owner || '—'}</div>
                </div>
                <div>
                  <b>Street association</b>
                  <div className="sub">Nearest centerline · {address.street}</div>
                </div>
                <div>
                  <b>Registry note</b>
                  <div className="sub">{address.issue}</div>
                </div>
              </div>
            )}

            <button type="button" className="btn primary full" onClick={onZoom}>
              ⌖ Zoom to this address
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
