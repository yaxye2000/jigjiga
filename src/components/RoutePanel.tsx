import { useMemo, useState } from 'react';
import type { AddressRecord } from '../lib/addressModel';
import { shortStreetAddress } from '../lib/addressModel';
import { t, type Lang } from '../lib/i18n';
import { routeTravelMinutes, type RouteResult } from '../lib/routeNetwork';

type Props = {
  lang: Lang;
  addresses: AddressRecord[];
  selectedId: string | null;
  routeResult: RouteResult | null;
  routeError: string | null;
  activeRoute: 'primary' | 'alternative';
  onActiveRoute: (id: 'primary' | 'alternative') => void;
  onCompute: (fromId: string, toId: string) => void;
  onClear: () => void;
};

function matchParcels(addresses: AddressRecord[], q: string): AddressRecord[] {
  const x = q.trim().toLowerCase();
  if (!x) return [];
  const tokens = x.split(/\s+/).filter(Boolean);
  return addresses
    .filter((a) => {
      const hay = [
        a.id,
        a.upi,
        a.street,
        a.siteNo,
        a.fileNo,
        a.blockNo,
        a.owner,
        shortStreetAddress(a),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(x) || tokens.every((tok) => hay.includes(tok));
    })
    .slice(0, 8);
}

function labelFor(a: AddressRecord): string {
  const bits = [
    a.fileNo ? `File ${a.fileNo}` : a.upi,
    a.owner || shortStreetAddress(a),
  ].filter(Boolean);
  return bits.join(' · ');
}

function Picker({
  lang,
  label,
  addresses,
  value,
  query,
  onQuery,
  onPick,
  onUseSelected,
}: {
  lang: Lang;
  label: string;
  addresses: AddressRecord[];
  value: AddressRecord | null;
  query: string;
  onQuery: (q: string) => void;
  onPick: (a: AddressRecord) => void;
  onUseSelected: () => void;
}) {
  const hits = useMemo(() => matchParcels(addresses, query), [addresses, query]);
  return (
    <div className="route-picker">
      <div className="route-picker-head">
        <b>{label}</b>
        <button type="button" className="btn route-mini" onClick={onUseSelected}>
          {t(lang, 'routeUseSelected')}
        </button>
      </div>
      {value ? <div className="route-picked">{labelFor(value)}</div> : null}
      <input
        type="search"
        value={query}
        placeholder={t(lang, 'routeSearchPlaceholder')}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (hits[0]) onPick(hits[0]);
        }}
        aria-label={label}
      />
      {query.trim() && hits.length > 0 ? (
        <ul className="route-hits">
          {hits.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => onPick(a)}>
                {labelFor(a)}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function resolveId(
  currentId: string | null,
  query: string,
  addresses: AddressRecord[],
): string | null {
  const q = query.trim();
  // Prefer what the user typed (e.g. DH-00290) over a stale "picked" chip.
  if (q) {
    const hits = matchParcels(addresses, q);
    if (!hits.length) return currentId;
    const ql = q.toLowerCase();
    const exact = hits.find(
      (a) =>
        a.id.toLowerCase() === ql ||
        a.upi.toLowerCase() === ql ||
        a.fileNo.toLowerCase() === ql ||
        a.blockNo.toLowerCase() === ql,
    );
    return (exact ?? hits[0]).id;
  }
  return currentId;
}

export function RoutePanel({
  lang,
  addresses,
  selectedId,
  routeResult,
  routeError,
  activeRoute,
  onActiveRoute,
  onCompute,
  onClear,
}: Props) {
  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [fromQ, setFromQ] = useState('');
  const [toQ, setToQ] = useState('');

  const from = useMemo(
    () => addresses.find((a) => a.id === fromId) ?? null,
    [addresses, fromId],
  );
  const to = useMemo(
    () => addresses.find((a) => a.id === toId) ?? null,
    [addresses, toId],
  );

  function useSelected(which: 'from' | 'to') {
    if (!selectedId) return;
    if (which === 'from') {
      setFromId(selectedId);
      setFromQ('');
    } else {
      setToId(selectedId);
      setToQ('');
    }
  }

  function runRoute() {
    const resolvedFrom = resolveId(fromId, fromQ, addresses);
    const resolvedTo = resolveId(toId, toQ, addresses);
    if (resolvedFrom && resolvedFrom !== fromId) {
      setFromId(resolvedFrom);
      setFromQ('');
    }
    if (resolvedTo && resolvedTo !== toId) {
      setToId(resolvedTo);
      setToQ('');
    }
    if (!resolvedFrom || !resolvedTo) return;
    onCompute(resolvedFrom, resolvedTo);
  }

  const canRoute =
    Boolean(fromId && toId && fromId !== toId) ||
    Boolean(fromQ.trim() && toQ.trim()) ||
    Boolean(fromId && toQ.trim()) ||
    Boolean(toId && fromQ.trim());

  return (
    <div className="group route-panel">
      <b>{t(lang, 'routeTitle')}</b>
      <div className="note">{t(lang, 'routeNote')}</div>

      <Picker
        lang={lang}
        label={t(lang, 'routeFrom')}
        addresses={addresses}
        value={from}
        query={fromQ}
        onQuery={(q) => {
          setFromQ(q);
          // Typing a new search replaces the previous pick.
          if (q.trim()) setFromId(null);
        }}
        onPick={(a) => {
          setFromId(a.id);
          setFromQ('');
        }}
        onUseSelected={() => useSelected('from')}
      />

      <Picker
        lang={lang}
        label={t(lang, 'routeTo')}
        addresses={addresses}
        value={to}
        query={toQ}
        onQuery={(q) => {
          setToQ(q);
          if (q.trim()) setToId(null);
        }}
        onPick={(a) => {
          setToId(a.id);
          setToQ('');
        }}
        onUseSelected={() => useSelected('to')}
      />

      <div className="route-actions">
        <button
          type="button"
          className="btn primary"
          disabled={!canRoute}
          onClick={runRoute}
        >
          {t(lang, 'routeCompute')}
        </button>
        {routeResult || routeError ? (
          <button type="button" className="btn" onClick={onClear}>
            {t(lang, 'routeClear')}
          </button>
        ) : null}
      </div>

      {routeError ? <div className="note warning route-error">{routeError}</div> : null}

      {routeResult ? (
        <div className="route-results">
          {(() => {
            const active =
              activeRoute === 'alternative' && routeResult.alternative
                ? routeResult.alternative
                : routeResult.primary;
            const eta = routeTravelMinutes(active.lengthM);
            const metres = Math.round(active.lengthM).toLocaleString();
            return (
              <div className="route-metrics">
                <div>
                  <b>{t(lang, 'routeDistance', { m: metres })}</b>
                </div>
                <div>{t(lang, 'routeWalk', { min: String(eta.walkMin) })}</div>
                <div>{t(lang, 'routeDrive', { min: String(eta.driveMin) })}</div>
              </div>
            );
          })()}

          <label className="route-option">
            <input
              type="radio"
              name="route-active"
              checked={activeRoute === 'primary'}
              onChange={() => onActiveRoute('primary')}
            />
            <span>
              <b>{t(lang, 'routePrimary')}</b>
              {' · '}
              {Math.round(routeResult.primary.lengthM).toLocaleString()} m
            </span>
          </label>

          {routeResult.alternative ? (
            <label className="route-option">
              <input
                type="radio"
                name="route-active"
                checked={activeRoute === 'alternative'}
                onChange={() => onActiveRoute('alternative')}
              />
              <span>
                <b>{t(lang, 'routeAlternative')}</b>
                {' · '}
                {Math.round(routeResult.alternative.lengthM).toLocaleString()} m
              </span>
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
