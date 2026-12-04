import { useMemo, useState } from 'react';
import type { AddressRecord } from '../lib/addressModel';
import { shortStreetAddress } from '../lib/addressModel';
import { floorName, type DemoBuilding, type UnitRecord } from '../lib/buildingModel';
import type { RoadAddress } from '../lib/dudahiddiRoadNames';
import { t, type Lang } from '../lib/i18n';

type Props = {
  lang: Lang;
  addresses: AddressRecord[];
  roads: RoadAddress[];
  /** Demo multi-unit buildings keyed by parcel id (empty until data is ready). */
  buildings: Map<string, DemoBuilding>;
  effectiveStatus: (a: AddressRecord) => string;
  onLocate: (a: AddressRecord) => void;
  onSelectUnit: (a: AddressRecord, unit: UnitRecord) => void;
  onLocateRoad: (r: RoadAddress) => void;
  /** When false, parcel search is still warming up. */
  searchReady?: boolean;
};

/** One building row; matching units are nested under it. */
type BuildingHit = {
  kind: 'building';
  parcel: AddressRecord;
  /** 0 for a plain (non-demo) parcel. */
  floors: number;
  unitCount: number;
  units: UnitRecord[];
  moreUnits: number;
};

type RoadHit = { kind: 'road'; item: RoadAddress };

type Hit = BuildingHit | RoadHit;

const MAX_BUILDINGS = 12;
const MAX_UNITS_PER_BUILDING = 3;

/** File numbers, UPIs, phones, block codes → prefer buildings over roads. */
function looksLikeParcelQuery(q: string): boolean {
  const x = q.trim();
  if (!x) return false;
  if (/^\d{2,}$/.test(x)) return true;
  if (/^b-\d+/i.test(x)) return true;
  if (/^(dh|jjg|p)-/i.test(x)) return true;
  if (/file\s*\d+/i.test(x)) return true;
  if (/\d{7,}/.test(x)) return true; // phone-ish
  return false;
}

function unitHay(u: UnitRecord): string {
  return [
    u.id,
    u.unitLabel,
    u.kind,
    u.businessName ?? '',
    u.address,
    `floor ${u.floor}`,
    `f${u.floor}`,
    u.letter,
  ]
    .join(' ')
    .toLowerCase();
}

/** How closely a parcel matches the typed query (higher = better). */
function parcelScore(a: AddressRecord, x: string): number {
  const id = a.id.toLowerCase();
  const upi = a.upi.toLowerCase();
  const file = a.fileNo.toLowerCase();
  const site = a.siteNo.toLowerCase();
  const block = a.blockNo.toLowerCase();
  if (id === x || upi === x) return 100;
  if (id.startsWith(x) || upi.startsWith(x)) return 90;
  if (file === x || site === x) return 80;
  if (block === x || block.replace(/^b-?/i, '') === x.replace(/^b-?/i, '')) return 70;
  if (id.includes(x) || upi.includes(x)) return 60;
  if (file.includes(x) || site.includes(x)) return 50;
  return 10;
}

function matchAll(
  addresses: AddressRecord[],
  roads: RoadAddress[],
  buildings: Map<string, DemoBuilding>,
  q: string,
): Hit[] {
  const x = q.trim().toLowerCase();
  if (!x) return [];
  const tokens = x.split(/\s+/).filter(Boolean);
  const matches = (hay: string) => hay.includes(x) || tokens.every((tok) => hay.includes(tok));
  const registryQ = looksLikeParcelQuery(q);

  const roadHits: RoadHit[] = registryQ
    ? []
    : roads
        .filter((r) => matches(`${r.name} ${r.hierarchy} ${r.id}`.toLowerCase()))
        .map((item) => ({ kind: 'road' as const, item }));

  const hits = new Map<string, BuildingHit & { score: number }>();

  // 1) Parcel-level matches (file no, UPI, owner, block, street…).
  for (const a of addresses) {
    const idFields = `${a.id} ${a.upi} ${a.fileNo} ${a.siteNo} ${a.blockNo}`.toLowerCase();
    const hay = registryQ
      ? idFields
      : [
          idFields,
          a.street,
          a.owner,
          a.phone,
          a.zone,
          shortStreetAddress(a),
          a.commune,
        ]
          .join(' ')
          .toLowerCase();
    if (!matches(hay)) continue;
    const b = buildings.get(a.id);
    const allUnits = b?.units ?? [];
    // Exact UPI/id hits: show the building, not a wall of nested demo units.
    const exactId = a.id.toLowerCase() === x || a.upi.toLowerCase() === x;
    hits.set(a.id, {
      kind: 'building',
      parcel: a,
      floors: b?.floors ?? 0,
      unitCount: allUnits.length,
      units: exactId || registryQ ? [] : allUnits.slice(0, MAX_UNITS_PER_BUILDING),
      moreUnits: exactId || registryQ ? 0 : Math.max(0, allUnits.length - MAX_UNITS_PER_BUILDING),
      score: parcelScore(a, x),
    });
  }

  // 2) Unit-level matches (G-01, floor 2, business name…) — grouped under their building.
  if (!registryQ) {
    const parcelById = new Map<string, AddressRecord>();
    for (const a of addresses) parcelById.set(a.id, a);
    for (const b of buildings.values()) {
      if (hits.has(b.parcelId)) continue;
      const unitMatches = b.units.filter((u) => matches(unitHay(u)));
      if (!unitMatches.length) continue;
      const parcel = parcelById.get(b.parcelId);
      if (!parcel) continue;
      hits.set(b.parcelId, {
        kind: 'building',
        parcel,
        floors: b.floors,
        unitCount: b.units.length,
        units: unitMatches.slice(0, MAX_UNITS_PER_BUILDING),
        moreUnits: Math.max(0, unitMatches.length - MAX_UNITS_PER_BUILDING),
        score: 20,
      });
    }
  }

  const buildingHits = [...hits.values()]
    .sort((a, b) => b.score - a.score || a.parcel.upi.localeCompare(b.parcel.upi))
    .slice(0, MAX_BUILDINGS)
    .map(({ score: _score, ...hit }) => hit);

  // Buildings first for registry-style queries and any building match.
  if (registryQ || buildingHits.length) {
    return [...buildingHits, ...roadHits].slice(0, MAX_BUILDINGS + 4);
  }
  return roadHits.slice(0, 12);
}

export function SearchBar({
  lang,
  addresses,
  roads,
  buildings,
  effectiveStatus,
  onLocate,
  onSelectUnit,
  onLocateRoad,
  searchReady = true,
}: Props) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const results = useMemo(
    () => matchAll(addresses, roads, buildings, q),
    [addresses, roads, buildings, q],
  );

  function find() {
    if (!searchReady && !q.trim()) {
      setOpen(true);
      return;
    }
    if (!q.trim()) {
      setOpen(true);
      return;
    }
    const hit = results[0];
    if (!hit) {
      setOpen(true);
      return;
    }
    if (hit.kind === 'road') {
      onLocateRoad(hit.item);
      setQ(hit.item.name);
    } else {
      onLocate(hit.parcel);
      setQ(hit.parcel.upi || hit.parcel.id);
    }
    setOpen(false);
  }

  return (
    <div className="bar">
      <span className="bar-icon" aria-hidden>
        ⌕
      </span>
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            find();
          } else if (e.key === 'Escape') setOpen(false);
        }}
        placeholder={
          searchReady ? t(lang, 'searchPlaceholder') : t(lang, 'searchIndexing')
        }
        aria-label={t(lang, 'searchAria')}
        autoComplete="off"
      />
      <button type="button" className="btn primary" onClick={find}>
        {t(lang, 'find')}
      </button>
      {open && q.trim() ? (
        <div className="search-results" role="listbox">
          {!results.length ? (
            <div className="search-empty">
              {!searchReady ? t(lang, 'searchEmptyIndexing') : t(lang, 'searchEmpty')}
            </div>
          ) : (
            results.map((hit) => {
              if (hit.kind === 'road') {
                return (
                  <button
                    key={`road-${hit.item.id}`}
                    type="button"
                    className="search-result"
                    onClick={() => {
                      onLocateRoad(hit.item);
                      setQ(hit.item.name);
                      setOpen(false);
                    }}
                  >
                    <strong>
                      {t(lang, 'searchRoad')} · {hit.item.name}
                    </strong>
                    <small>Dudahiddi · {hit.item.hierarchy}</small>
                  </button>
                );
              }

              const a = hit.parcel;
              const hasFloors = hit.floors > 0;
              const block = a.blockNo ? ` · ${a.blockNo}` : '';
              const file = a.fileNo ? ` · File ${a.fileNo}` : '';
              return (
                <div key={`bld-${a.id}`} className="search-building">
                  <button
                    type="button"
                    className="search-result"
                    onClick={() => {
                      onLocate(a);
                      setQ(a.upi || a.id);
                      setOpen(false);
                    }}
                  >
                    <strong>
                      {hasFloors ? t(lang, 'searchBuilding') : t(lang, 'searchParcel')} ·{' '}
                      {a.upi || a.id}
                    </strong>
                    <small>
                      {shortStreetAddress(a)}
                      {block}
                      {file}
                      {hasFloors
                        ? ` · ${hit.floors} fl · ${hit.unitCount} units`
                        : ` · ${a.owner || '—'} · ${effectiveStatus(a)}`}
                    </small>
                  </button>
                  {hit.units.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className="search-result search-unit"
                      onClick={() => {
                        onSelectUnit(a, u);
                        setQ(u.id);
                        setOpen(false);
                      }}
                    >
                      <strong>
                        {floorName(lang, u.floor)} · {u.unitLabel}
                        {u.businessName ? ` · ${u.businessName}` : ''}
                      </strong>
                      <small>
                        {u.id} · {shortStreetAddress(a)}
                      </small>
                    </button>
                  ))}
                  {hit.moreUnits > 0 ? (
                    <div className="search-more">
                      {t(lang, 'moreUnits', { n: String(hit.moreUnits) })}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );
}
