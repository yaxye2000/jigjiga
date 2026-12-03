export type OrthoTile = {
  id: string;
  url: string;
  west: number;
  east: number;
  south: number;
  north: number;
  width?: number;
  height?: number;
};

export type OrthoManifest = {
  crs: string;
  tiles: OrthoTile[];
  /** Optional single-image stitch of all neighborhoods (preferred basemap). */
  mosaic?: OrthoTile;
};

export async function loadOrthoManifest(): Promise<OrthoManifest> {
  const res = await fetch('/ortho/manifest.json');
  if (!res.ok) throw new Error(`Ortho manifest missing (${res.status})`);
  return (await res.json()) as OrthoManifest;
}
