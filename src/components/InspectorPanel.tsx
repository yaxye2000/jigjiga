import { useEffect, useMemo, useRef } from 'react';
import type { AddressRecord, CivicServiceId } from '../lib/addressModel';
import { civicServicesForParcel, shortStreetAddress } from '../lib/addressModel';
import { t, type Lang } from '../lib/i18n';
import {
  WORKFLOW_STEPS,
  isStepDone,
  workflowProgressForParcel,
} from '../lib/projectWorkflow';

type Tab = 'overview' | 'spatial' | 'services' | 'history';

type Props = {
  lang: Lang;
  address: AddressRecord | null;
  status: string;
  tab: Tab;
  onTab: (t: Tab) => void;
  onZoom: () => void;
  focusNonce?: number;
};

const SERVICE_LABEL: Record<CivicServiceId, 'rowTax' | 'rowPermit' | 'rowWater' | 'rowWaste'> = {
  tax: 'rowTax',
  permit: 'rowPermit',
  water: 'rowWater',
  waste: 'rowWaste',
};

const SERVICE_ICON: Record<CivicServiceId, string> = {
  tax: '◈',
  permit: '▣',
  water: '◉',
  waste: '◇',
};

function Fact({ k, v, emphasize }: { k: string; v: string; emphasize?: boolean }) {
  return (
    <div className={`pi-fact${emphasize ? ' pi-fact-key' : ''}`}>
      <span>{k}</span>
      <b>{v}</b>
    </div>
  );
}

export function InspectorPanel({
  lang,
  address,
  status,
  tab,
  onTab,
  onZoom,
  focusNonce = 0,
}: Props) {
  const rootRef = useRef<HTMLElement | null>(null);
  const services = useMemo(
    () => (address ? civicServicesForParcel(address.upi) : []),
    [address?.upi],
  );
  const progress = useMemo(
    () => (address ? workflowProgressForParcel(address.matched) : null),
    [address?.matched],
  );

  useEffect(() => {
    if (focusNonce < 1 || !address) return;
    rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [focusNonce, address?.id]);

  return (
    <aside
      className={`panel detail-panel${address ? ' detail-panel-active' : ''}`}
      ref={rootRef}
      id="parcel-identity"
    >
      <div className="ph pi-ph">
        <span>{t(lang, 'parcelIdentity')}</span>
      </div>

      <div className="tabs pi-tabs" role="tablist">
        {(
          [
            ['overview', 'tabIdentity'],
            ['spatial', 'tabSpatial'],
            ['services', 'tabServices'],
            ['history', 'tabSource'],
          ] as const
        ).map(([id, key]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? 'active' : ''}
            onClick={() => onTab(id)}
          >
            {t(lang, key)}
          </button>
        ))}
      </div>

      <div className="detail pi-detail">
        {!address ? (
          <div className="pi-empty">
            <div className="pi-empty-icon" aria-hidden>
              ⌖
            </div>
            <p className="sub">{t(lang, 'selectHint')}</p>
          </div>
        ) : (
          <>
            <div className="pi-hero">
              <div className="pi-hero-copy">
                <b>{shortStreetAddress(address)}</b>
                <span className="pi-hero-meta">
                  {address.matched
                    ? t(lang, 'matchedParcelSub')
                    : t(lang, 'unmatchedParcelSub')}
                </span>
              </div>
              <span className={`status ${status}`}>{status}</span>
            </div>

            {tab === 'overview' && (
              <div className="pi-section">
                <div className="pi-card pi-identity-list">
                  <Fact k={t(lang, 'rowCity')} v={address.city} />
                  <Fact k={t(lang, 'rowSubcity')} v={address.commune} />
                  <Fact k={t(lang, 'rowStreet')} v={address.street} />
                  <Fact k={t(lang, 'rowBlock')} v={address.blockNo || '—'} />
                  <Fact k={t(lang, 'rowUpi')} v={address.upi} emphasize />
                  <Fact k={t(lang, 'rowOwner')} v={address.owner || '—'} />
                  <Fact k={t(lang, 'rowPhone')} v={address.phone || '—'} />
                  <Fact k={t(lang, 'rowLandUse')} v={address.zone || '—'} />
                </div>

                <div className="note pi-note">
                  {t(lang, 'searchLabel')}: <b>{address.fileNo || address.siteNo || '—'}</b>
                  {address.blockNo ? (
                    <>
                      {' '}
                      · {t(lang, 'blockLabel')} <b>{address.blockNo}</b>
                    </>
                  ) : null}
                  {address.owner ? (
                    <>
                      {' '}
                      · {t(lang, 'ownerLabel')} <b>{address.owner}</b>
                    </>
                  ) : null}
                </div>

                <button type="button" className="btn pi-btn-secondary" onClick={() => onTab('spatial')}>
                  {t(lang, 'inspectGeometry')}
                </button>
              </div>
            )}

            {tab === 'spatial' && (
              <div className="pi-section">
                <div className="pi-metrics">
                  <div className="pi-metric">
                    <span>{t(lang, 'rowEasting')}</span>
                    <b>{address.lng.toFixed(2)}</b>
                  </div>
                  <div className="pi-metric">
                    <span>{t(lang, 'rowNorthing')}</span>
                    <b>{address.lat.toFixed(2)}</b>
                  </div>
                  <div className="pi-metric wide">
                    <span>{t(lang, 'rowShapeArea')}</span>
                    <b>
                      {address.shapeArea != null ? `${address.shapeArea.toFixed(1)} m²` : '—'}
                    </b>
                  </div>
                </div>

                <div className="pi-card">
                  <div className="pi-card-title">{t(lang, 'tabSpatial')}</div>
                  <Fact k={t(lang, 'rowCrs')} v="Adindan / UTM 38N (EPSG:20138)" />
                  <Fact k={t(lang, 'rowStreetAssoc')} v={address.streetId || '—'} />
                  <Fact
                    k={t(lang, 'rowUrbanBlock')}
                    v={address.blockNo || t(lang, 'outsideRoadFace')}
                  />
                  <Fact k={t(lang, 'rowSourceLandUse')} v={address.detailLan || '—'} />
                </div>

                <div className="note pi-note spatial">{t(lang, 'spatialNote')}</div>
              </div>
            )}

            {tab === 'services' && (
              <div className="svc-panel">
                <div className="svc-join">
                  <div>
                    <span className="svc-kicker">{t(lang, 'rowJoinKey')}</span>
                    <b className="svc-upi">{address.upi}</b>
                  </div>
                  <span className="svc-live">{t(lang, 'svcLive')}</span>
                </div>

                <div className="svc-heading">{t(lang, 'servicesHeading')}</div>
                <div className="svc-grid">
                  {services.map((s, i) => (
                    <div key={s.id} className={`svc-card${s.connected ? ' connected' : ''}`}>
                      <div className="svc-card-top">
                        <span className="svc-icon" aria-hidden>
                          {SERVICE_ICON[s.id]}
                        </span>
                        <span className="svc-index">{String(i + 1).padStart(2, '0')}</span>
                      </div>
                      <b>{t(lang, SERVICE_LABEL[s.id])}</b>
                      <span className="svc-ref">
                        {t(lang, 'svcAccount')} · {s.ref}
                      </span>
                      <span className={`svc-pill${s.connected ? ' on' : ''}`}>
                        {s.connected ? t(lang, 'svcConnected') : '—'}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="note svc-note">{t(lang, 'servicesNote')}</div>
              </div>
            )}

            {tab === 'history' && progress && (
              <div className="workflow pi-workflow">
                <div className="workflow-head">
                  <b>{t(lang, 'wfHeading')}</b>
                  <p className="sub">{t(lang, 'wfSubheading')}</p>
                </div>

                <ol className="workflow-steps">
                  {WORKFLOW_STEPS.map((step) => {
                    const done = isStepDone(step.id, progress.completedThrough);
                    const current = progress.current === step.id;
                    const state = done ? 'done' : current ? 'current' : 'pending';
                    const badge =
                      state === 'done'
                        ? t(lang, 'wfDone')
                        : state === 'current'
                          ? t(lang, 'wfCurrent')
                          : t(lang, 'wfPending');
                    return (
                      <li key={step.id} className={`workflow-step workflow-step-${state}`}>
                        <div className="workflow-step-top">
                          <span className="workflow-num">{step.id}</span>
                          <span className={`workflow-badge workflow-badge-${state}`}>{badge}</span>
                        </div>
                        <b>{t(lang, step.titleKey)}</b>
                        <div className="sub">{t(lang, step.detailKey)}</div>
                        {step.id === '07' && address.matched ? (
                          <div className="workflow-evidence">
                            Dudahid_Matched_Only · RECORD_ID {address.objectId} · EPSG:20138
                          </div>
                        ) : null}
                        {step.id === '04' && address.street ? (
                          <div className="workflow-evidence">
                            {t(lang, 'nearestCenterline')} · {address.street}
                          </div>
                        ) : null}
                        {step.id === '05' && (address.blockNo || address.upi) ? (
                          <div className="workflow-evidence">
                            {[address.blockNo, address.upi].filter(Boolean).join(' · ')}
                          </div>
                        ) : null}
                        {step.id === '06' && address.matched ? (
                          <div className="workflow-evidence">MATCHED · {address.status}</div>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}

            <button type="button" className="btn primary full pi-zoom" onClick={onZoom}>
              ⌖ {t(lang, 'zoomAddress')}
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
