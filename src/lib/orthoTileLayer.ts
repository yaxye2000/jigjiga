import L from 'leaflet';
import type { OrthoTile } from './orthoBasemap';

/**
 * Outside true ortho footprint only.
 * Mosaic stays opaque (continuous city coverage). Neighborhood JPGs punch baked
 * sand so beige nodata never paints over the mosaic — transparent holes then show
 * mosaic underneath, never EMPTY black inside the city.
 */
const EMPTY = '#1e293b';
const ORTHO_CACHE = 'presentation-v12-mosaic-opaque-6k';
/** Base CSS tile size; canvas pixels scale with devicePixelRatio for retina sharpness. */
const TILE_CSS = 512;

/** Exact sand from scripts/ortho-presentation.mjs — tight so desert terrain stays. */
const SAND_R = 214;
const SAND_G = 199;
const SAND_B = 168;
const SAND_TOL = 5;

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

/** Strip only pipeline-baked sand so beige never covers the map. */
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

  const destW = ((csx1 - sx0) / fullSw) * tilePx - ((csx0 - sx0) / fullSw) * tilePx;
  const destH = ((csy1 - sy0) / fullSh) * tilePx - ((csy0 - sy0) / fullSh) * tilePx;
  const srcW = csx1 - csx0;
  const srcH = csy1 - csy0;
  const upscaling = srcW < destW * 0.92 || srcH < destH * 0.92;
  ctx.imageSmoothingEnabled = upscaling;
  if (upscaling) ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    csx0,
    csy0,
    srcW,
    srcH,
    ((csx0 - sx0) / fullSw) * tilePx,
    ((csy0 - sy0) / fullSh) * tilePx,
    destW,
    destH,
  );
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
   * JPG first so production never waits on missing HQ.
   * Mosaic: keep opaque (city base). Neighborhoods: punch sand so beige nodata
   * does not cover the mosaic — holes fall through to mosaic, not black EMPTY.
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
      // Mosaic must stay opaque — punching it opens black holes on deploy.
      store.set(key, isMosaic ? img : punchExactSand(img));

      // Local HQ upgrade for neighborhoods only (HQ alpha over mosaic is fine).
      if (
        !isMosaic &&
        hqUrl !== jpgUrl &&
        !(this._hqTried as Set<string>).has(key)
      ) {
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
        /* missing raster — tile stays EMPTY outside footprint */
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
        const mImg = images.get('__mosaic__');

        // Mosaic first = continuous city coverage (no black holes between neighborhoods).
        if (mosaic && mImg) {
          drawOrtho(ctx, mImg, mosaic, tileWest, tileEast, tileSouth, tileNorth, tilePx);
        }

        for (const t of this._neighborhoods as OrthoTile[]) {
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
