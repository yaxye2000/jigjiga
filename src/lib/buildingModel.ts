import type { AddressRecord } from './addressModel';
import { shortStreetAddress } from './addressModel';
import { t, type Lang } from './i18n';

/**
 * DEMO multi-unit buildings — synthetic, NOT SURVEYED.
 * 1,500 matched parcels become 3–5 floor buildings with 1–2 units per floor.
 * Everything is derived from a stable hash, so ids and addresses never change on reload.
 */

export const DEMO_BUILDING_COUNT = 1500;
const DEMO_SEED = 'jigjiga-demo-buildings-v1';

export type UnitKind = 'shop' | 'pharmacy' | 'tailor' | 'phone' | 'mobile-money' | 'clinic' | 'residential' | 'office';

export type UnitRecord = {
  /** `${parcel.upi}-F${floor}-${letter}` */
  id: string;
  parcelId: string;
  /** 1 = ground floor, 2 and up = upper floors. */
  floor: number;
  /** Letter within the floor (A or B). */
  letter: 'A' | 'B';
  /** Ground: "G-01"/"G-02". Upper: "Unit A"/"Unit B". */
  unitLabel: string;
  kind: UnitKind;
  businessName: string | null;
  address: string;
};

export type DemoBuilding = {
  parcelId: string;
  objectId: number;
  upi: string;
  floors: number;
  units: UnitRecord[];
  /** Parcel street name only (e.g. "Jidka Qaranka"). */
  buildingAddress: string;
};

/** FNV-1a 32-bit — stable across reloads and browsers. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function selectionHash(a: AddressRecord): number {
  return fnv1a(`${DEMO_SEED}:select:${a.objectId}`);
}

/**
 * Pick the demo parcels: stratified by blockNo (quota per block), then topped up
 * or trimmed in global hash order so the total is exactly `target` when possible.
 */
export function selectDemoParcelIds(
  addresses: AddressRecord[],
  target = DEMO_BUILDING_COUNT,
): Set<string> {
  const n = addresses.length;
  if (n <= target) return new Set(addresses.map((a) => a.id));

  const fraction = target / n;
  const byBlock = new Map<string, AddressRecord[]>();
  for (const a of addresses) {
    const key = a.blockNo || '—';
    const list = byBlock.get(key);
    if (list) list.push(a);
    else byBlock.set(key, [a]);
  }

  const picked = new Map<string, AddressRecord>();
  for (const list of byBlock.values()) {
    list.sort((x, y) => selectionHash(x) - selectionHash(y));
    const quota = Math.floor(list.length * fraction);
    for (let i = 0; i < quota; i++) picked.set(list[i].id, list[i]);
  }

  if (picked.size < target) {
    const rest = addresses
      .filter((a) => !picked.has(a.id))
      .sort((x, y) => selectionHash(x) - selectionHash(y));
    for (const a of rest) {
      if (picked.size >= target) break;
      picked.set(a.id, a);
    }
  } else if (picked.size > target) {
    const ordered = [...picked.values()].sort((x, y) => selectionHash(x) - selectionHash(y));
    picked.clear();
    for (const a of ordered.slice(0, target)) picked.set(a.id, a);
  }

  return new Set(picked.keys());
}

const COMMERCIAL: { kind: UnitKind; prefix: string }[] = [
  { kind: 'shop', prefix: 'Dukaan' },
  { kind: 'pharmacy', prefix: 'Farmasi' },
  { kind: 'tailor', prefix: 'Dharka' },
  { kind: 'phone', prefix: 'Taleefan' },
  { kind: 'mobile-money', prefix: 'Lacag' },
  { kind: 'clinic', prefix: 'Caafimaad' },
];

const BUSINESS_STEMS = [
  'Barwaaqo',
  'Nabad',
  'Horumar',
  'Midnimo',
  'Ifiin',
  'Qaranka',
  'Geedka',
  'Badda',
  'Iskuulka',
  'Hormar',
] as const;

function pick<T>(list: readonly T[], seed: number): T {
  return list[seed % list.length];
}

function buildUnitsFor(parcel: AddressRecord, floors: number): UnitRecord[] {
  const short = shortStreetAddress(parcel);
  const units: UnitRecord[] = [];

  for (let floor = 1; floor <= floors; floor++) {
    const unitsOnFloor = 1 + (fnv1a(`${DEMO_SEED}:units:${parcel.upi}:${floor}`) % 2);
    for (let u = 0; u < unitsOnFloor; u++) {
      const letter: 'A' | 'B' = u === 0 ? 'A' : 'B';
      const seed = fnv1a(`${DEMO_SEED}:unit:${parcel.upi}:${floor}:${letter}`);
      const stem = pick(BUSINESS_STEMS, seed >>> 4);

      if (floor === 1) {
        const comm = pick(COMMERCIAL, seed);
        const unitLabel = `G-0${u + 1}`;
        units.push({
          id: `${parcel.upi}-F${floor}-${letter}`,
          parcelId: parcel.id,
          floor,
          letter,
          unitLabel,
          kind: comm.kind,
          businessName: `${comm.prefix} ${stem}`,
          address: `Shop ${unitLabel}, ${short}`,
        });
      } else {
        const isOffice = seed % 4 === 0;
        units.push({
          id: `${parcel.upi}-F${floor}-${letter}`,
          parcelId: parcel.id,
          floor,
          letter,
          unitLabel: `Unit ${letter}`,
          kind: isOffice ? 'office' : 'residential',
          businessName: isOffice ? `Xafiiska ${stem}` : null,
          address: `Floor ${floor} · Unit ${letter}, ${short}`,
        });
      }
    }
  }
  return units;
}

/** Localised floor name: "Ground" / "Floor 2". */
export function floorName(lang: Lang, floor: number): string {
  return floor === 1 ? t(lang, 'floorGround') : t(lang, 'floorN', { n: String(floor) });
}

/** Build every demo building once (cheap: ~1,500 × a few hashes). */
export function buildDemoBuildings(
  addresses: AddressRecord[],
  selectedParcelIds: Set<string>,
): Map<string, DemoBuilding> {
  const out = new Map<string, DemoBuilding>();
  for (const parcel of addresses) {
    if (!selectedParcelIds.has(parcel.id)) continue;
    const floors = 3 + (fnv1a(`${DEMO_SEED}:floors:${parcel.upi}`) % 3);
    out.set(parcel.id, {
      parcelId: parcel.id,
      objectId: parcel.objectId,
      upi: parcel.upi,
      floors,
      units: buildUnitsFor(parcel, floors),
      buildingAddress: shortStreetAddress(parcel),
    });
  }
  return out;
}