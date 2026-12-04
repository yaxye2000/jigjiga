import { useEffect, useMemo, useRef, useState } from 'react';
import type { AddressRecord } from '../lib/addressModel';
import { shortStreetAddress } from '../lib/addressModel';
import { floorName, type DemoBuilding, type UnitKind, type UnitRecord } from '../lib/buildingModel';
import { outerRings } from '../lib/footprint';
import type { Lang } from '../lib/i18n';
import { createBuildingScene, type BuildingScene } from './explorer/buildingScene';

/**
 * Multi-Unit Building Explorer: full-screen 3D model of a demo building with its
 * inventory, unit inspector and parcel/occupancy tabs. Loaded lazily (Three.js).
 */

type Tab = 'building' | 'parcel' | 'occupancy';

type Props = {
  lang: Lang;
  buildings: Map<string, DemoBuilding>;
  parcelById: Map<string, AddressRecord>;
  getFootprint: (a: AddressRecord) => GeoJSON.Geometry | null;
  initialParcelId: string | null;
  initialUnitId: string | null;
  focusedParcelId?: string | null;
  onClose: () => void;
  onLocate: (parcel: AddressRecord, unit: UnitRecord) => void;
};

const TXT: Record<Lang, Record<string, string>> = {
  en: {
    title: '3D Multi-Unit Building Explorer',
    subtitle: 'Interactive building, floors and units linked to demo site addresses on real streets',
    badge: 'SYNTHETIC UNITS · NOT SURVEYED',
    close: 'Close',
    tabBuilding: 'Building & units',
    tabParcel: 'Address & parcel',
    tabOccupancy: 'Businesses & occupancy',
    currentBuilding: 'Current selected building',
    inventory: 'Multi-unit inventory',
    inventoryHint: 'Select a building to inspect ground-floor shops and upper units.',
    filterBuildings: 'Filter by UPI, street, unit or business',
    showing: 'Showing {n} of {total}',
    noMatch: 'No buildings match this filter.',
    unitsCount: '{n} units',
    floorsCount: '{n} floors',
    note: 'Units and businesses are demonstration records attached to real parcels. They are not surveyed.',
    stageCaption: '3D building model · click any level to inspect a unit',
    stageChip: '3D perspective · {deg}° · {floors} floors · {units} units',
    rotateLeft: 'Rotate ↶',
    rotateRight: 'Rotate ↷',
    reset: 'Reset view',
    noOutline: 'This parcel outline is not available for 3D.',
    selectHint: 'Select a building to begin.',
    selectedTitle: 'Selected building and unit',
    multi: 'MULTI-PREMISES DEMO',
    permanentUnit: 'Permanent unit',
    addressable: 'Addressable premises',
    floor: 'Floor',
    use: 'Use',
    business: 'Business',
    residential: 'Residential',
    owner: 'Owner',
    buildingUnits: 'Building units',
    filterUnits: 'Filter units or businesses',
    locate: 'Locate on map',
    parcelDetails: 'Parcel details',
    copy: 'Copy address',
    copied: 'Copied',
    footerL: 'JIGJIGA ADDRESSING · DEMONSTRATION',
    footerR: 'Dudahiddi pilot · Adindan EPSG:20138',
    parcelTitle: 'Address & parcel',
    upi: 'UPI',
    file: 'File no.',
    block: 'Block',
    street: 'Street',
    site: 'Site no.',
    zone: 'Land use',
    status: 'Status',
    phone: 'Phone',
    area: 'Area (m²)',
    easting: 'Easting',
    northing: 'Northing',
    occupancyTitle: 'Units by use',
    colFloor: 'Floor',
    colUnit: 'Unit',
    colUse: 'Use',
    colBusiness: 'Business',
    colAddress: 'Address',
  },
  fr: {
    title: 'Explorateur 3D des bâtiments multi-unités',
    subtitle: 'Bâtiment, étages et unités interactifs, liés aux adresses de démonstration sur de vraies rues',
    badge: 'UNITÉS SYNTHÉTIQUES · NON RELEVÉES',
    close: 'Fermer',
    tabBuilding: 'Bâtiment et unités',
    tabParcel: 'Adresse et parcelle',
    tabOccupancy: 'Commerces et occupation',
    currentBuilding: 'Bâtiment actuellement sélectionné',
    inventory: 'Inventaire multi-unités',
    inventoryHint: 'Sélectionnez un bâtiment pour voir les boutiques du rez-de-chaussée et les unités supérieures.',
    filterBuildings: 'Filtrer par UPI, rue, unité ou commerce',
    showing: 'Affichage de {n} sur {total}',
    noMatch: 'Aucun bâtiment ne correspond à ce filtre.',
    unitsCount: '{n} unités',
    floorsCount: '{n} étages',
    note: 'Les unités et commerces sont des données de démonstration rattachées à de vraies parcelles. Non relevées.',
    stageCaption: 'Modèle 3D · cliquez sur un niveau pour inspecter une unité',
    stageChip: 'Perspective 3D · {deg}° · {floors} étages · {units} unités',
    rotateLeft: 'Pivoter ↶',
    rotateRight: 'Pivoter ↷',
    reset: 'Réinitialiser',
    noOutline: 'Le contour de cette parcelle n’est pas disponible en 3D.',
    selectHint: 'Sélectionnez un bâtiment pour commencer.',
    selectedTitle: 'Bâtiment et unité sélectionnés',
    multi: 'DÉMO MULTI-LOCAUX',
    permanentUnit: 'Unité permanente',
    addressable: 'Local adressable',
    floor: 'Étage',
    use: 'Usage',
    business: 'Commerce',
    residential: 'Résidentiel',
    owner: 'Propriétaire',
    buildingUnits: 'Unités du bâtiment',
    filterUnits: 'Filtrer les unités ou commerces',
    locate: 'Localiser sur la carte',
    parcelDetails: 'Détails parcelle',
    copy: 'Copier l’adresse',
    copied: 'Copié',
    footerL: 'ADRESSAGE JIGJIGA · DÉMONSTRATION',
    footerR: 'Projet pilote Dudahiddi · Adindan EPSG:20138',
    parcelTitle: 'Adresse et parcelle',
    upi: 'UPI',
    file: 'N° dossier',
    block: 'Bloc',
    street: 'Rue',
    site: 'N° site',
    zone: 'Usage du sol',
    status: 'Statut',
    phone: 'Téléphone',
    area: 'Surface (m²)',
    easting: 'Est',
    northing: 'Nord',
    occupancyTitle: 'Unités par usage',
    colFloor: 'Étage',
    colUnit: 'Unité',
    colUse: 'Usage',
    colBusiness: 'Commerce',
    colAddress: 'Adresse',
  },
};

const KIND: Record<UnitKind, Record<Lang, string>> = {
  shop: { en: 'Shop', fr: 'Boutique' },
  pharmacy: { en: 'Pharmacy', fr: 'Pharmacie' },
  tailor: { en: 'Tailor', fr: 'Couture' },
  phone: { en: 'Phone repair', fr: 'Réparation téléphone' },
  'mobile-money': { en: 'Mobile money', fr: 'Mobile money' },
  clinic: { en: 'Clinic', fr: 'Clinique' },
  residential: { en: 'Residential', fr: 'Résidentiel' },
  office: { en: 'Office', fr: 'Bureau' },
};

function tr(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let s = TXT[lang][key] ?? TXT.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

/** Ground-floor shop first, then the upper units, in a stable order. */
function defaultUnit(b: DemoBuilding): UnitRecord | null {
  return b.units.find((u) => u.floor === 1) ?? b.units[0] ?? null;
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="bx-row">
      <span>{k}</span>
      <b>{v}</b>
    </div>
  );
}

export default function BuildingExplorer({
  lang,
  buildings,
  parcelById,
  getFootprint,
  initialParcelId,
  initialUnitId,
  focusedParcelId = null,
  onClose,
  onLocate,
}: Props) {
  const L = (key: string, vars?: Record<string, string | number>) => tr(lang, key, vars);

  const entries = useMemo(() => {
    const out: { b: DemoBuilding; parcel: AddressRecord; hay: string }[] = [];
    for (const b of buildings.values()) {
      const parcel = parcelById.get(b.parcelId);
      if (!parcel) continue;
      const hay = [
        b.upi,
        shortStreetAddress(parcel),
        parcel.blockNo,
        parcel.owner,
        parcel.fileNo,
        ...b.units.map((u) => `${u.unitLabel} ${u.businessName ?? ''}`),
      ]
        .join(' ')
        .toLowerCase();
      out.push({ b, parcel, hay });
    }
    out.sort((x, y) => x.b.upi.localeCompare(y.b.upi, undefined, { numeric: true }));
    return out;
  }, [buildings, parcelById]);

  const lockedEntry = useMemo(
    () => (focusedParcelId ? entries.find((e) => e.b.parcelId === focusedParcelId) ?? null : null),
    [entries, focusedParcelId],
  );
  const lockedToParcel = Boolean(lockedEntry);

  const [tab, setTab] = useState<Tab>('building');
  const [parcelId, setParcelId] = useState<string | null>(() => {
    if (focusedParcelId && buildings.has(focusedParcelId)) return focusedParcelId;
    return initialParcelId && buildings.has(initialParcelId) ? initialParcelId : (entries[0]?.b.parcelId ?? null);
  });
  const [unitId, setUnitId] = useState<string | null>(initialUnitId);
  const [filter, setFilter] = useState('');
  const [unitFilter, setUnitFilter] = useState('');
  const [angle, setAngle] = useState(35);
  const [copied, setCopied] = useState(false);

  const building = parcelId ? (buildings.get(parcelId) ?? null) : null;
  const parcel = parcelId ? (parcelById.get(parcelId) ?? null) : null;
  const unit = useMemo(() => {
    if (!building) return null;
    return building.units.find((u) => u.id === unitId) ?? defaultUnit(building);
  }, [building, unitId]);
  const footprint = useMemo(() => (parcel ? getFootprint(parcel) : null), [parcel, getFootprint]);

  const sortedUnits = useMemo(
    () =>
      building
        ? [...building.units].sort((a, b) => b.floor - a.floor || a.letter.localeCompare(b.letter))
        : [],
    [building],
  );

  useEffect(() => {
    if (!lockedEntry) return;
    setParcelId(lockedEntry.b.parcelId);
    setUnitId((prev) => prev ?? defaultUnit(lockedEntry.b)?.id ?? null);
  }, [lockedEntry]);

  const q = filter.trim().toLowerCase();
  const filtered = useMemo(() => {
    const source = lockedEntry ? [lockedEntry] : entries;
    return q ? source.filter((e) => e.hay.includes(q)) : source;
  }, [entries, lockedEntry, q]);
  const shown = filtered.slice(0, 150);

  const uq = unitFilter.trim().toLowerCase();
  const unitRows = sortedUnits.filter(
    (u) => !uq || `${u.unitLabel} ${u.businessName ?? ''} ${u.address}`.toLowerCase().includes(uq),
  );

  function pickBuilding(id: string) {
    const b = buildings.get(id);
    setParcelId(id);
    setUnitId(b ? (defaultUnit(b)?.id ?? null) : null);
  }

  // --- 3D stage: created while the building tab is open -------------------
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BuildingScene | null>(null);

  useEffect(() => {
    if (tab !== 'building' || !stageRef.current || !building || !footprint) return;
    const scene = createBuildingScene({
      container: stageRef.current,
      building,
      rings: outerRings(footprint),
      selectedUnitId: unit?.id ?? null,
      levelLabel: (floor) => floorName(lang, floor),
      onPick: (id) => setUnitId(id),
      onAngle: (deg) => setAngle(deg),
    });
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
    // Scene is rebuilt per building/tab/language; selection is synced below.
  }, [tab, building, footprint, lang]);

  useEffect(() => {
    sceneRef.current?.setSelected(unit?.id ?? null);
  }, [unit?.id, tab, building, footprint]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function copyAddress() {
    if (!unit) return;
    try {
      await navigator.clipboard.writeText(unit.address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable; ignore */
    }
  }

  const kindCounts = useMemo(() => {
    const m = new Map<UnitKind, number>();
    for (const u of building?.units ?? []) m.set(u.kind, (m.get(u.kind) ?? 0) + 1);
    return [...m.entries()];
  }, [building]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'building', label: L('tabBuilding') },
    { id: 'parcel', label: L('tabParcel') },
    { id: 'occupancy', label: L('tabOccupancy') },
  ];

  return (
    <div className="bx-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bx-modal" role="dialog" aria-modal="true" aria-label={L('title')}>
        <header className="bx-head">
          <div>
            <h2>{L('title')}</h2>
            <p>{L('subtitle')}</p>
          </div>
          <span className="bx-warn">{L('badge')}</span>
          <button type="button" className="bx-close" onClick={onClose} aria-label={L('close')}>
            ×
          </button>
        </header>

        <nav className="bx-tabs" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? 'active' : ''}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className={`bx-body${lockedToParcel ? ' bx-body-locked' : ''}`}>
          {/* Left: inventory */}
          <aside className="bx-left">
            {lockedEntry ? (
              <>
                <div className="bx-kicker">{L('currentBuilding')}</div>
                <div className="bx-card bx-card-static active">
                  <span className="bx-card-top">
                    <strong>BLD-{lockedEntry.b.upi}</strong>
                    <span className="bx-pill">{L('unitsCount', { n: lockedEntry.b.units.length })}</span>
                  </span>
                  <small>{shortStreetAddress(lockedEntry.parcel)}</small>
                  <small className="bx-faint">
                    {L('floorsCount', { n: lockedEntry.b.floors })} · {lockedEntry.parcel.owner || '—'}
                  </small>
                </div>
                <div className="bx-kicker bx-mt">{L('buildingUnits')}</div>
                <input
                  className="bx-input"
                  placeholder={L('filterUnits')}
                  value={unitFilter}
                  onChange={(e) => setUnitFilter(e.target.value)}
                />
                <div className="bx-unit-list">
                  {unitRows.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className={`bx-unit${u.id === unit?.id ? ' active' : ''}`}
                      onClick={() => {
                        setUnitId(u.id);
                        setTab('building');
                      }}
                    >
                      <b>{u.unitLabel}</b>
                      <span>
                        {floorName(lang, u.floor)} · {u.businessName ?? L('residential')}
                      </span>
                    </button>
                  ))}
                  {unitRows.length === 0 ? <div className="bx-empty">{L('noMatch')}</div> : null}
                </div>
              </>
            ) : (
              <>
                <div className="bx-kicker">{L('inventory')}</div>
                <p className="bx-muted">{L('inventoryHint')}</p>
                <input
                  className="bx-input"
                  placeholder={L('filterBuildings')}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <div className="bx-count">{L('showing', { n: shown.length, total: filtered.length })}</div>
                <div className="bx-list">
                  {shown.map(({ b, parcel: p }) => (
                    <button
                      key={b.parcelId}
                      type="button"
                      className={`bx-card${b.parcelId === parcelId ? ' active' : ''}`}
                      onClick={() => pickBuilding(b.parcelId)}
                    >
                      <span className="bx-card-top">
                        <strong>BLD-{b.upi}</strong>
                        <span className="bx-pill">{L('unitsCount', { n: b.units.length })}</span>
                      </span>
                      <small>{shortStreetAddress(p)}</small>
                      <small className="bx-faint">
                        {L('floorsCount', { n: b.floors })} · {p.owner || '—'}
                      </small>
                    </button>
                  ))}
                  {filtered.length === 0 ? <div className="bx-empty">{L('noMatch')}</div> : null}
                </div>
                <div className="bx-note">{L('note')}</div>
              </>
            )}
          </aside>

          {/* Centre: model / parcel / occupancy */}
          <section className="bx-center">
            {tab === 'building' ? (
              footprint && building ? (
                <div className="bx-stage">
                  <div className="bx-host" ref={stageRef} />
                  <div className="bx-caption">{L('stageCaption')}</div>
                  <div className="bx-chip">
                    {L('stageChip', { deg: angle, floors: building.floors, units: building.units.length })}
                  </div>
                  <div className="bx-controls">
                    <button type="button" onClick={() => sceneRef.current?.rotate(-45)}>
                      {L('rotateLeft')}
                    </button>
                    <button type="button" onClick={() => sceneRef.current?.rotate(45)}>
                      {L('rotateRight')}
                    </button>
                    <button type="button" onClick={() => sceneRef.current?.reset()}>
                      {L('reset')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bx-empty big">{L('noOutline')}</div>
              )
            ) : null}

            {tab === 'parcel' && parcel ? (
              <div className="bx-card-wide">
                <h3>{L('parcelTitle')}</h3>
                <h4>{shortStreetAddress(parcel)}</h4>
                <div className="bx-grid2">
                  <Row k={L('upi')} v={parcel.upi} />
                  <Row k={L('file')} v={parcel.fileNo || '—'} />
                  <Row k={L('block')} v={parcel.blockNo || '—'} />
                  <Row k={L('street')} v={parcel.street || '—'} />
                  <Row k={L('site')} v={parcel.siteNo || '—'} />
                  <Row k={L('zone')} v={parcel.zone || '—'} />
                  <Row k={L('status')} v={parcel.status || '—'} />
                  <Row k={L('owner')} v={parcel.owner || '—'} />
                  <Row k={L('phone')} v={parcel.phone || '—'} />
                  <Row k={L('area')} v={parcel.shapeArea != null ? parcel.shapeArea.toFixed(1) : '—'} />
                  <Row k={L('easting')} v={parcel.lng.toFixed(2)} />
                  <Row k={L('northing')} v={parcel.lat.toFixed(2)} />
                </div>
              </div>
            ) : null}

            {tab === 'occupancy' && building ? (
              <div className="bx-card-wide">
                <h3>{L('occupancyTitle')}</h3>
                <div className="bx-kinds">
                  {kindCounts.map(([kind, n]) => (
                    <span key={kind} className="bx-pill">
                      {KIND[kind][lang]} · {n}
                    </span>
                  ))}
                </div>
                <div className="bx-table-wrap">
                  <table className="bx-table">
                    <thead>
                      <tr>
                        <th>{L('colFloor')}</th>
                        <th>{L('colUnit')}</th>
                        <th>{L('colUse')}</th>
                        <th>{L('colBusiness')}</th>
                        <th>{L('colAddress')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedUnits.map((u) => (
                        <tr
                          key={u.id}
                          className={u.id === unit?.id ? 'active' : ''}
                          onClick={() => {
                            setUnitId(u.id);
                            setTab('building');
                          }}
                        >
                          <td>{floorName(lang, u.floor)}</td>
                          <td>{u.unitLabel}</td>
                          <td>{KIND[u.kind][lang]}</td>
                          <td>{u.businessName ?? L('residential')}</td>
                          <td>{u.address}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </section>

          {/* Right: selected unit */}
          <aside className="bx-right">
            {unit && building && parcel ? (
              <>
                <div className="bx-kicker">{L('selectedTitle')}</div>
                <h3 className="bx-h3">{unit.unitLabel}</h3>
                <div className="bx-sub">
                  BLD-{building.upi} · {shortStreetAddress(parcel)}
                </div>
                <span className="bx-green">{L('multi')}</span>

                <div className="bx-detail">
                  <Row k={L('permanentUnit')} v={unit.id} />
                  <Row k={L('addressable')} v={unit.address} />
                  <Row k={L('floor')} v={floorName(lang, unit.floor)} />
                  <Row k={L('use')} v={KIND[unit.kind][lang]} />
                  <Row k={L('business')} v={unit.businessName ?? L('residential')} />
                  <Row k={L('owner')} v={parcel.owner || '—'} />
                </div>

                <div className="bx-actions">
                  <button type="button" className="bx-btn primary" onClick={() => onLocate(parcel, unit)}>
                    {L('locate')}
                  </button>
                  <button type="button" className="bx-btn" onClick={() => setTab('parcel')}>
                    {L('parcelDetails')}
                  </button>
                  <button type="button" className="bx-btn" onClick={copyAddress}>
                    {copied ? L('copied') : L('copy')}
                  </button>
                </div>
                {!lockedEntry ? (
                  <>
                    <div className="bx-kicker bx-mt">{L('buildingUnits')}</div>
                    <input
                      className="bx-input"
                      placeholder={L('filterUnits')}
                      value={unitFilter}
                      onChange={(e) => setUnitFilter(e.target.value)}
                    />
                    <div className="bx-unit-list">
                      {unitRows.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          className={`bx-unit${u.id === unit.id ? ' active' : ''}`}
                          onClick={() => {
                            setUnitId(u.id);
                            setTab('building');
                          }}
                        >
                          <b>{u.unitLabel}</b>
                          <span>
                            {floorName(lang, u.floor)} · {u.businessName ?? L('residential')}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="bx-note">{L('note')}</div>
                )}
              </>
            ) : (
              <div className="bx-empty">{L('selectHint')}</div>
            )}
          </aside>
        </div>

        <footer className="bx-foot">
          <span>{L('footerL')}</span>
          <span>{L('footerR')}</span>
        </footer>
      </div>
    </div>
  );
}
