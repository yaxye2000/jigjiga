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

/**
 * Always keep deployable JPG URLs in the manifest.
 * Optional local HQ PNGs are layered on in orthoTileLayer (never block painting).
 */
export async function loadOrthoManifest(): Promise<OrthoManifest> {
  const res = await fetch('/ortho/manifest.json');
  if (!res.ok) throw new Error(`Ortho manifest missing (${res.status})`);
  const raw = (await res.json()) as OrthoManifest;
  const toDeploy = (url: string) =>
    String(url)
      .replace(/\.hq\.png$/i, '.webp')
      .replace(/\.png$/i, '.webp');
  return {
    ...raw,
    tiles: (raw.tiles ?? []).map((t) => ({
      ...t,
      // Prefer punched WebP (alpha); never point at missing .hq.png
      url: toDeploy(t.url),
    })),
    mosaic: raw.mosaic
      ? {
          ...raw.mosaic,
          url: String(raw.mosaic.url)
            .replace(/\.hq\.png$/i, '.jpg')
            .replace(/\.png$/i, '.jpg')
            .replace(/\.webp$/i, '.jpg'),
        }
      : undefined,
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
