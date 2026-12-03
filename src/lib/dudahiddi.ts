/** Dudahiddi ortho / pilot box (Adindan metres, EPSG:20138). */

export const DUDAHIDDI = {
  id: 'Dudahiddi',
  label: 'Dudahiddi',
  west: 249_834.653,
  east: 258_390.781,
  south: 1_034_193.481,
  north: 1_041_076.52,
} as const;

export function inDudahiddi(easting: number, northing: number): boolean {
  return (
    easting >= DUDAHIDDI.west &&
    easting <= DUDAHIDDI.east &&
    northing >= DUDAHIDDI.south &&
    northing <= DUDAHIDDI.north
  );
}
