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
  /** Optional single-image stitch of all neighborhoods (preferred ImageOverlay). */
  mosaic?: OrthoTile;
};

/** XYZ pyramid for Adindan metre CRS (see scripts/build-ortho-tiles.mjs). */
export type TileManifest = {
  available: boolean;
  crs: string;
  urlTemplate: string;
  minZoom: number;
  maxZoom: number;
  tileSize: number;
  bounds: {
    west: number;
    east: number;
    south: number;
    north: number;
  };
};

/** Prefer lossless HQ neighborhood rasters when the path is still a presentation JPG. */
function preferHqNeighborhood(tile: OrthoTile): OrthoTile {
  if (!/\.jpg$/i.test(tile.url)) return tile;
  const hqUrl = tile.url.replace(/\.jpg$/i, '.hq.png');
  return { ...tile, url: hqUrl };
}

export async function loadOrthoManifest(): Promise<OrthoManifest> {
  const res = await fetch('/ortho/manifest.json');
  if (!res.ok) throw new Error(`Ortho manifest missing (${res.status})`);
  const raw = (await res.json()) as OrthoManifest;
  return {
    ...raw,
    tiles: (raw.tiles ?? []).map(preferHqNeighborhood),
  };
}

/**
 * Prefer prebuilt XYZ tiles when `public/tiles/manifest.json` exists.
 * Missing file → ImageOverlay mosaic fallback (no throw).
 */
export async function loadTileManifest(): Promise<TileManifest | null> {
  try {
    const res = await fetch('/tiles/manifest.json', { cache: 'force-cache' });
    if (!res.ok) return null;
    const raw = (await res.json()) as TileManifest;
    if (!raw?.urlTemplate || !raw.bounds || raw.available === false) return null;
    return { ...raw, available: true };
  } catch {
    return null;
  }
}
