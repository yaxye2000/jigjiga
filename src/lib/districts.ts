/**
 * Neighborhood extents for leadership navigation (Adindan metres, EPSG:20138).
 * Bounds align with public/ortho/manifest.json tiles + mosaic.
 */
export type DistrictBounds = {
  id: string;
  label: string;
  west: number;
  east: number;
  south: number;
  north: number;
};

export const DISTRICTS: DistrictBounds[] = [
  {
    id: 'Dudahiddi',
    label: 'Dudahiddi',
    west: 249834.653,
    east: 258390.781,
    south: 1034193.481,
    north: 1041076.52,
  },
  {
    id: 'Qoordheere',
    label: 'Qoordheere',
    west: 255292.765,
    east: 265140.629,
    south: 1034169.74,
    north: 1043198.455,
  },
  {
    id: 'Laaca',
    label: 'Laaca',
    west: 258883.525,
    east: 272127.89,
    south: 1030460.123,
    north: 1041957.337,
  },
  {
    id: 'Garabcase',
    label: 'Garabcase',
    west: 257740.807,
    east: 268380.795,
    south: 1027516.5,
    north: 1034193.631,
  },
  {
    id: 'Kaaraamardha',
    label: 'Kaaraamardha',
    west: 249902.442,
    east: 259083.161,
    south: 1027311.339,
    north: 1035983.188,
  },
];

export const FULL_MOSAIC: DistrictBounds = {
  id: 'mosaic',
  label: 'Full imagery',
  west: 249834.653,
  east: 272127.89,
  south: 1027311.339,
  north: 1043198.455,
};

export function districtToLatLngBounds(d: DistrictBounds): [[number, number], [number, number]] {
  return [
    [d.south, d.west],
    [d.north, d.east],
  ];
}

/** Rectangle outlines for all districts (Adindan metres as GeoJSON). */
export function districtsAsFeatureCollection(): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: DISTRICTS.map((d) => ({
      type: 'Feature' as const,
      properties: { id: d.id, name: d.label, DISTRICT: d.label },
      geometry: {
        type: 'Polygon' as const,
        coordinates: [
          [
            [d.west, d.south],
            [d.east, d.south],
            [d.east, d.north],
            [d.west, d.north],
            [d.west, d.south],
          ],
        ],
      },
    })),
  };
}
