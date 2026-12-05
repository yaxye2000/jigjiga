import L from 'leaflet';
import type { OrthoTile } from './orthoBasemap';

/**
 * Production vs local:
 * - Local upgrades to gitignored .hq.png (alpha already clean) → looks sharp.
 * - Deploy only has JPGs with baked sand (#d6c7a8). Punch that sand to transparent,
 *   but first paint a soft city underlay inside the mosaic footprint so holes are
 *   never EMPTY black. Outside the city stays slate.
 */
const EMPTY = '#1e293b';
/** Soft terrain under punched sand — never slate (that caused live black holes). */
const CITY_PAD = '#c4b294';
const ORTHO_CACHE = 'presentation-v13-punch-all-pad';
/** Base CSS tile size; canvas pixels scale with devicePixelRatio for retina sharpness. */
const TILE_CSS = 512;

/** Exact sand from scripts/ortho-presentation.mjs — tight so desert terrain stays. */
const SAND_R = 214;
const SAND_G = 199;
const SAND_B = 168;
const SAND_TOL = 8;

type OrthoGridOptions = L.GridLayerOptions & {
  mosaic: OrthoTile | null;
  neighborhoods: OrthoTile[];
};

type DrawSource = HTMLCanvasElement | HTMLImageElement | ImageBitmap;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

async function decodeSource(url: string): Promise<DrawSource> {
  const img = await loadImage(url);
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(img, {
        premultiplyAlpha: 'default',
        colorSpaceConversion: 'default',
      });
    } catch {
      return img;
    }
  }
  return img;
}

function sourceSize(img: DrawSource): { w: number; h: number } {
  if (img instanceof HTMLImageElement) return { w: img.naturalWidth, h: img.naturalHeight };
  return { w: img.width, h: img.height };
}

function intersects(
  a: { west: number; east: number; south: number; north: number },
  west: number,
  east: number,
  south: number,
  north: number,
): boolean {
  return !(east <= a.west || west >= a.east || north <= a.south || south >= a.north);
}

function toJpgUrl(url: string): string {
  return String(url)
    .replace(/\.hq\.png(?=$|\?)/i, '.jpg')
    .replace(/\.png(?=$|\?)/i, '.jpg');
}

function toHqUrl(url: string): string {
  const base = String(url).replace(/\?.*$/, '');
  if (/\.hq\.png$/i.test(base)) return String(url);
  return String(url).replace(/\.jpg(?=$|\?)/i, '.hq.png');
}

/** Strip pipeline-baked sand so beige never covers real imagery. */
function punchExactSand(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return c;
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, c.width, c.height);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (
      Math.abs(d[i] - SAND_R) <= SAND_TOL &&
      Math.abs(d[i + 1] - SAND_G) <= SAND_TOL &&
      Math.abs(d[i + 2] - SAND_B) <= SAND_TOL
    ) {
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(imageData, 0, 0);
  return c;
}

/** Soft pad under the mosaic footprint so punched sand never falls through to EMPTY. */
function fillCityPad(
  ctx: CanvasRenderingContext2D,
  footprint: OrthoTile,
  tileWest: number,
  tileEast: number,
  tileSouth: number,
  tileNorth: number,
  tilePx: number,
) {
  if (!intersects(footprint, tileWest, tileEast, tileSouth, tileNorth)) return;
  const worldW = tileEast - tileWest;
  const worldH = tileNorth - tileSouth;
  if (worldW <= 0 || worldH <= 0) return;
  const x0 = ((Math.max(footprint.west, tileWest) - tileWest) / worldW) * tilePx;
  const x1 = ((Math.min(footprint.east, tileEast) - tileWest) / worldW) * tilePx;
  const y0 = ((tileNorth - Math.min(footprint.north, tileNorth)) / worldH) * tilePx;
  const y1 = ((tileNorth - Math.max(footprint.south, tileSouth)) / worldH) * tilePx;
  // +1px overlap kills thin black seams between Leaflet canvas tiles.
  ctx.fillStyle = CITY_PAD;
  ctx.fillRect(x0 - 1, y0 - 1, x1 - x0 + 2, y1 - y0 + 2);
}

function drawOrtho(
  ctx: CanvasRenderingContext2D,
  img: DrawSource,
  tile: OrthoTile,
  tileWest: number,
  tileEast: number,
  tileSouth: number,
  tileNorth: number,
  tilePx: number,
) {
  const { w: nw, h: nh } = sourceSize(img);
  const worldW = tile.east - tile.west;
  const worldH = tile.north - tile.south;
  if (worldW <= 0 || worldH <= 0 || !nw) return;

  const sx0 = ((tileWest - tile.west) / worldW) * nw;
  const sx1 = ((tileEast - tile.west) / worldW) * nw;
  const sy0 = ((tile.north - tileNorth) / worldH) * nh;
  const sy1 = ((tile.north - tileSouth) / worldH) * nh;
  const fullSw = sx1 - sx0;
  const fullSh = sy1 - sy0;
  if (fullSw <= 0 || fullSh <= 0) return;

  const csx0 = Math.max(0, sx0);
  const csy0 = Math.max(0, sy0);
  const csx1 = Math.min(nw, sx1);
  const csy1 = Math.min(nh, sy1);
  if (csx1 <= csx0 || csy1 <= csy0) return;

  let destX = ((csx0 - sx0) / fullSw) * tilePx;
  let destY = ((csy0 - sy0) / fullSh) * tilePx;
  let destW = ((csx1 - sx0) / fullSw) * tilePx - destX;
  let destH = ((csy1 - sy0) / fullSh) * tilePx - destY;
  // Bleed 1px to hide grid seams between adjacent canvas tiles.
  destX -= 1;
  destY -= 1;
  destW += 2;
  destH += 2;

  const srcW = csx1 - csx0;
  const srcH = csy1 - csy0;
  const upscaling = srcW < destW * 0.92 || srcH < destH * 0.92;
  ctx.imageSmoothingEnabled = upscaling;
  if (upscaling) ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, csx0, csy0, srcW, srcH, destX, destY, destW, destH);
}

const OrthoMosaicGrid = L.GridLayer.extend({
  initialize(options: OrthoGridOptions) {
    // @ts-expect-error Leaflet extend
    L.GridLayer.prototype.initialize.call(this, options);
    this._mosaic = options.mosaic;
    this._neighborhoods = options.neighborhoods ?? [];
    this._images = new Map<string, DrawSource>();
    this._pending = new Map<string, Promise<void>>();
    this._hqTried = new Set<string>();
  },

  /**
   * JPG first (always). Punch sand on mosaic + neighborhoods.
   * City pad underlay prevents black; punched sand prevents beige blocks.
   * Local HQ upgrade for neighborhoods only.
   */
  _loadOne(key: string, url: string): Promise<void> {
    const store = this._images as Map<string, DrawSource>;
    const pending = this._pending as Map<string, Promise<void>>;
    if (store.has(key)) return Promise.resolve();
    const hit = pending.get(key);
    if (hit) return hit;

    const isMosaic = key === '__mosaic__';
    const jpgUrl = `${toJpgUrl(url)}`;
    const hqUrl = `${toHqUrl(url)}`;
    const cache = (u: string) => {
      const bare = u.split('?')[0];
      const id = bare.match(/\/ortho\/([^/?]+)/i)?.[1] ?? bare;
      return `${u}${u.includes('?') ? '&' : '?'}v=${ORTHO_CACHE}-${id}`;
    };

    const job = (async () => {
      const img = await loadImage(cache(jpgUrl));
      store.set(key, punchExactSand(img));

      if (!isMosaic && hqUrl !== jpgUrl && !(this._hqTried as Set<string>).has(key)) {
        (this._hqTried as Set<string>).add(key);
        decodeSource(cache(hqUrl))
          .then((hq) => {
            store.set(key, hq);
            try {
              (this as L.GridLayer).redraw();
            } catch {
              /* ignore */
            }
          })
          .catch(() => {
            /* HQ optional on production */
          });
      }
    })()
      .catch(() => {
        /* missing raster — city pad / EMPTY remain */
      })
      .finally(() => {
        pending.delete(key);
      });

    pending.set(key, job);
    return job;
  },

  _ensureImages(
    tileWest: number,
    tileEast: number,
    tileSouth: number,
    tileNorth: number,
  ): Promise<void> {
    if (!this._pending) this._pending = new Map<string, Promise<void>>();
    const jobs: Promise<void>[] = [];
    const mosaic = this._mosaic as OrthoTile | null;
    const neighborhoods = this._neighborhoods as OrthoTile[];

    if (mosaic) {
      jobs.push(this._loadOne('__mosaic__', mosaic.url));
    }

    for (const t of neighborhoods) {
      if (!intersects(t, tileWest, tileEast, tileSouth, tileNorth)) continue;
      jobs.push(this._loadOne(t.id, t.url));
    }

    return Promise.all(jobs).then(() => undefined);
  },

  createTile(coords: L.Coords, done: L.DoneCallback) {
    const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
    const tilePx = Math.round(TILE_CSS * dpr);
    const canvas = document.createElement('canvas');
    canvas.width = tilePx;
    canvas.height = tilePx;
    canvas.style.width = `${TILE_CSS}px`;
    canvas.style.height = `${TILE_CSS}px`;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      setTimeout(() => done(undefined, canvas), 0);
      return canvas;
    }
    ctx.fillStyle = EMPTY;
    ctx.fillRect(0, 0, tilePx, tilePx);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      done(undefined, canvas);
    };

    const paint = () => {
      try {
        const b = (this as L.GridLayer & {
          _tileCoordsToBounds: (c: L.Coords) => L.LatLngBounds;
        })._tileCoordsToBounds(coords);
        const tileWest = b.getWest();
        const tileEast = b.getEast();
        const tileSouth = b.getSouth();
        const tileNorth = b.getNorth();
        const images = this._images as Map<string, DrawSource>;
        const mosaic = this._mosaic as OrthoTile | null;
        const neighborhoods = this._neighborhoods as OrthoTile[];
        const mImg = images.get('__mosaic__');

        // Soft pad inside city so punched sand ≠ black (deploy has no HQ alpha).
        const padFootprint =
          mosaic ??
          neighborhoods.reduce<OrthoTile | null>((acc, t) => {
            if (!acc) return { ...t, id: 'union' };
            return {
              id: 'union',
              url: '',
              west: Math.min(acc.west, t.west),
              east: Math.max(acc.east, t.east),
              south: Math.min(acc.south, t.south),
              north: Math.max(acc.north, t.north),
            };
          }, null);
        if (padFootprint) {
          fillCityPad(ctx, padFootprint, tileWest, tileEast, tileSouth, tileNorth, tilePx);
        }

        if (mosaic && mImg) {
          drawOrtho(ctx, mImg, mosaic, tileWest, tileEast, tileSouth, tileNorth, tilePx);
        }

        for (const t of neighborhoods) {
          if (!intersects(t, tileWest, tileEast, tileSouth, tileNorth)) continue;
          const img = images.get(t.id);
          if (!img) continue;
          drawOrtho(ctx, img, t, tileWest, tileEast, tileSouth, tileNorth, tilePx);
        }
      } catch {
        /* keep empty outside footprint */
      }
      finish();
    };

    try {
      const b = (this as L.GridLayer & {
        _tileCoordsToBounds: (c: L.Coords) => L.LatLngBounds;
      })._tileCoordsToBounds(coords);
      this._ensureImages(b.getWest(), b.getEast(), b.getSouth(), b.getNorth())
        .then(paint)
        .catch(finish);
    } catch {
      finish();
    }
    return canvas;
  },
});

export function createOrthoMosaicGridLayer(
  mosaic: OrthoTile | null,
  neighborhoods: OrthoTile[],
  maxZoom: number,
): L.GridLayer {
  return new (OrthoMosaicGrid as unknown as {
    new (opts: OrthoGridOptions): L.GridLayer;
  })({
    mosaic,
    neighborhoods,
    tileSize: TILE_CSS,
    minZoom: 0,
    maxZoom,
    opacity: 1,
    pane: 'orthoPane',
    updateWhenIdle: false,
    keepBuffer: 2,
    className: 'ortho-grid-layer',
  });
}
