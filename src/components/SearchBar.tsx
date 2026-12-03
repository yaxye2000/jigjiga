import { useMemo, useState } from 'react';
import type { AddressRecord } from '../lib/addressModel';
import { shortStreetAddress } from '../lib/addressModel';
import type { RoadAddress } from '../lib/dudahiddiRoadNames';
import { t, type Lang } from '../lib/i18n';

type Props = {
  lang: Lang;
  addresses: AddressRecord[];
  roads: RoadAddress[];
  effectiveStatus: (a: AddressRecord) => string;
  onLocate: (a: AddressRecord) => void;
  onLocateRoad: (r: RoadAddress) => void;
  /** When false, parcel search is still warming up. */
  searchReady?: boolean;
};

type Hit =
  | { kind: 'parcel'; item: AddressRecord }
  | { kind: 'road'; item: RoadAddress };

/** File numbers, UPIs, phones, block codes → prefer parcels over roads. */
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

function matchAll(addresses: AddressRecord[], roads: RoadAddress[], q: string): Hit[] {
  const x = q.trim().toLowerCase();
  if (!x) return [];
  const tokens = x.split(/\s+/).filter(Boolean);

  const roadHits: Hit[] = roads
    .filter((r) => {
      const hay = `${r.name} ${r.hierarchy} ${r.id}`.toLowerCase();
      return hay.includes(x) || tokens.every((t) => hay.includes(t));
    })
    .map((item) => ({ kind: 'road' as const, item }));

  const parcelHits: Hit[] = addresses
    .filter((a) => {
      const hay = [
        a.id,
        a.upi,
        a.street,
        a.siteNo,
        a.fileNo,
        a.blockNo,
        a.owner,
        a.phone,
        a.zone,
        shortStreetAddress(a),
        a.commune,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(x) || tokens.every((t) => hay.includes(t));
    })
    .map((item) => ({ kind: 'parcel' as const, item }));

  // Prefer parcels for registry-style queries so Find opens Parcel identity.
  if (looksLikeParcelQuery(q) || parcelHits.length) {
    return [...parcelHits, ...roadHits].slice(0, 12);
  }
  return [...roadHits, ...parcelHits].slice(0, 12);
}

export function SearchBar({
  lang,
  addresses,
  roads,
  effectiveStatus,
  onLocate,
  onLocateRoad,
  searchReady = true,
}: Props) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const results = useMemo(() => matchAll(addresses, roads, q), [addresses, roads, q]);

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
      onLocate(hit.item);
      setQ(parcelLabel(hit.item));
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
            results.map((hit) =>
              hit.kind === 'road' ? (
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
              ) : (
                <button
                  key={`parcel-${hit.item.id}`}
                  type="button"
                  className="search-result"
                  onClick={() => {
                    onLocate(hit.item);
                    setQ(parcelLabel(hit.item));
                    setOpen(false);
                  }}
                >
                  <strong>
                    {t(lang, 'searchParcel')} · {parcelLabel(hit.item)}
                  </strong>
                  <small>
                    {hit.item.owner || '—'} · {hit.item.upi} · {effectiveStatus(hit.item)}
                  </small>
                </button>
              ),
            )
          )}
        </div>
      ) : null}
    </div>
  );
}

function parcelLabel(a: AddressRecord): string {
  const block = a.blockNo ? ` · ${a.blockNo}` : '';
  if (a.fileNo) return `${shortStreetAddress(a)}${block} · File ${a.fileNo}`;
  return `${shortStreetAddress(a)}${block}`;
}
