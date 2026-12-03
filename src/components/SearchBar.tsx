import { useMemo, useState } from 'react';
import type { AddressRecord } from '../lib/addressModel';
import { shortStreetAddress } from '../lib/addressModel';
import type { RoadAddress } from '../lib/dudahiddiRoadNames';

type Props = {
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

  return [...roadHits, ...parcelHits].slice(0, 12);
}

export function SearchBar({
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
      setQ('Wadada');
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
          searchReady
            ? 'Search road, block, or parcel… e.g. B-0142, Wadada Weyn, 3308'
            : 'Map is ready — finishing search index…'
        }
        aria-label="Search Dudahiddi roads, blocks, and parcels"
        autoComplete="off"
      />
      <button type="button" className="btn primary" onClick={find}>
        Find
      </button>
      {open && q.trim() ? (
        <div className="search-results" role="listbox">
          {!results.length ? (
            <div className="search-empty">
              {!searchReady
                ? 'Search index is still loading — try again in a moment, or click a parcel on the map.'
                : 'No matches. Try a block (B-0142), road name, file number, or owner.'}
            </div>
          ) : (
            results.map((hit) =>
              hit.kind === 'road' ? (
                <button
                  key={hit.item.id}
                  type="button"
                  className="search-result"
                  onClick={() => {
                    onLocateRoad(hit.item);
                    setQ(hit.item.name);
                    setOpen(false);
                  }}
                >
                  <strong>🛣 {hit.item.name}</strong>
                  <small>Dudahiddi road · {hit.item.hierarchy}</small>
                </button>
              ) : (
                <button
                  key={hit.item.id}
                  type="button"
                  className="search-result"
                  onClick={() => {
                    onLocate(hit.item);
                    setQ(parcelLabel(hit.item));
                    setOpen(false);
                  }}
                >
                  <strong>{parcelLabel(hit.item)}</strong>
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
