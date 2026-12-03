import { useEffect, useRef } from 'react';
import type { AddressRecord } from '../lib/addressModel';
import { serviceLinkStatus, shortStreetAddress } from '../lib/addressModel';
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

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="data-row">
      <span>{k}</span>
      <span>{v}</span>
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
      <div className="ph">{t(lang, 'parcelIdentity')}</div>
      <div className="tabs" role="tablist">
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
            className={tab === id ? 'active' : ''}
            onClick={() => onTab(id)}
          >
            {t(lang, key)}
          </button>
        ))}
      </div>

      <div className="detail">
        {!address ? (
          <p className="sub">{t(lang, 'selectHint')}</p>
        ) : (
          <>
            <div className="detail-head">
              <b>{shortStreetAddress(address)}</b>
              <span className={`status ${status}`}>{status}</span>
            </div>

            {tab === 'overview' && (
              <>
                <Row k={t(lang, 'rowCity')} v={address.city} />
                <Row k={t(lang, 'rowSubcity')} v={address.commune} />
                <Row k={t(lang, 'rowStreet')} v={address.street} />
                <Row k={t(lang, 'rowBlock')} v={address.blockNo || '—'} />
                <Row k={t(lang, 'rowUpi')} v={address.upi} />
                <Row k={t(lang, 'rowOwner')} v={address.owner || '—'} />
                <Row k={t(lang, 'rowPhone')} v={address.phone || '—'} />
                <Row k={t(lang, 'rowLandUse')} v={address.zone} />
                <div className="note">
                  {t(lang, 'searchLabel')} <b>{address.fileNo || address.siteNo}</b>
                  {address.blockNo ? (
                    <>
                      {' '}
                      · {t(lang, 'blockLabel')} <b>{address.blockNo}</b>
                    </>
                  ) : null}
                </div>
                <button type="button" className="btn primary" onClick={() => onTab('spatial')}>
                  {t(lang, 'inspectGeometry')}
                </button>
              </>
            )}

            {tab === 'spatial' && (
              <>
                <Row k={t(lang, 'rowCrs')} v="Adindan / UTM 38N (EPSG:20138)" />
                <Row k={t(lang, 'rowEasting')} v={address.lng.toFixed(2)} />
                <Row k={t(lang, 'rowNorthing')} v={address.lat.toFixed(2)} />
                <Row k={t(lang, 'rowStreetAssoc')} v={address.streetId || '—'} />
                <Row
                  k={t(lang, 'rowUrbanBlock')}
                  v={address.blockNo || t(lang, 'outsideRoadFace')}
                />
                <Row k={t(lang, 'rowSourceLandUse')} v={address.detailLan || '—'} />
                <Row
                  k={t(lang, 'rowShapeArea')}
                  v={address.shapeArea != null ? address.shapeArea.toFixed(1) : '—'}
                />
                <div className="note warning">{t(lang, 'spatialNote')}</div>
              </>
            )}

            {tab === 'services' && (
              <>
                <Row k={t(lang, 'rowJoinKey')} v={address.upi} />
                <Row k={t(lang, 'rowTax')} v={serviceLinkStatus()} />
                <Row k={t(lang, 'rowPermit')} v={serviceLinkStatus()} />
                <Row k={t(lang, 'rowWater')} v={serviceLinkStatus()} />
                <Row k={t(lang, 'rowWaste')} v={serviceLinkStatus()} />
                <div className="note warning">{t(lang, 'servicesNote')}</div>
              </>
            )}

            {tab === 'history' && (
              <div className="workflow">
                <div className="workflow-head">
                  <b>{t(lang, 'wfHeading')}</b>
                  <p className="sub">{t(lang, 'wfSubheading')}</p>
                </div>

                <ol className="workflow-steps">
                  {(() => {
                    const progress = workflowProgressForParcel(address.matched);
                    return WORKFLOW_STEPS.map((step) => {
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
                    });
                  })()}
                </ol>
              </div>
            )}

            <button type="button" className="btn primary full" onClick={onZoom}>
              ⌖ {t(lang, 'zoomAddress')}
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
