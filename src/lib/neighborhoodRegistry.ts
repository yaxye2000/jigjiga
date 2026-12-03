/**
 * Multi-neighborhood registry catalogue (Phase 4).
 * Same address model for every matched parcel extract; only Dudahiddi ships today.
 * Optional PostGIS / service APIs plug in via `serviceApi` when agencies connect.
 */

export type NeighborhoodRegistryEntry = {
  id: string;
  label: string;
  /** Relative path under public/ when a matched extract exists. */
  matchedGeoJsonGz: string | null;
  status: 'live' | 'planned';
  /** When true, useGisData loads this extract into the map + search index. */
  loadInApp: boolean;
};

export const NEIGHBORHOOD_REGISTRIES: NeighborhoodRegistryEntry[] = [
  {
    id: 'Dudahiddi',
    label: 'Dudahiddi',
    matchedGeoJsonGz: 'dudahid_matched.geojson.gz',
    status: 'live',
    loadInApp: true,
  },
  {
    id: 'Qoordheere',
    label: 'Qoordheere',
    matchedGeoJsonGz: null,
    status: 'planned',
    loadInApp: false,
  },
  {
    id: 'Laaca',
    label: 'Laaca',
    matchedGeoJsonGz: null,
    status: 'planned',
    loadInApp: false,
  },
  {
    id: 'Garabcase',
    label: 'Garabcase',
    matchedGeoJsonGz: null,
    status: 'planned',
    loadInApp: false,
  },
  {
    id: 'Kaaraamardha',
    label: 'Kaaraamardha',
    matchedGeoJsonGz: null,
    status: 'planned',
    loadInApp: false,
  },
];

/** Live extracts currently wired into the app. */
export function activeNeighborhoods(): NeighborhoodRegistryEntry[] {
  return NEIGHBORHOOD_REGISTRIES.filter((n) => n.loadInApp && n.matchedGeoJsonGz);
}

export function registryCoverageNote(): string {
  const live = activeNeighborhoods().map((n) => n.label).join(', ');
  return `Registry parcels: ${live || 'none'} pilot · Imagery: all five neighborhoods · Civic APIs: not connected`;
}

/**
 * Optional future backends — not called until agencies provide endpoints.
 * Keeps Phase 4 scale path documented in code without fake live joins.
 */
export type ScaleBackendConfig = {
  postgisUrl: string | null;
  serviceApiBase: string | null;
};

export const SCALE_BACKEND: ScaleBackendConfig = {
  postgisUrl: null,
  serviceApiBase: null,
};
