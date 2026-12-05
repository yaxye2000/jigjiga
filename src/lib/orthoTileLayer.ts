import L from 'leaflet';
import type { OrthoTile } from './orthoBasemap';

/**
 * Neighborhood imagery only. Prefer WebP-with-alpha (sand already punched offline).
 * JPG fallback still punches sand + flatten-gap beige at runtime.
 */
const EMPTY = '#1e293b';
const ORTHO_CACHE = 'presentation-v17-webp-alpha';
const TILE_CSS = 768;

const PUNCH = [
  { r: 214, g: 199, b: 168, tol: 14 },
  { r: 196, g: 178, b: 148, tol: 10 },
  { r: 195, g: 178, b: 148, tol: 8 },
  { r: 194, g: 177, b: 147, tol: 8 },
] as const;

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

/** Prefer WebP; map legacy png/hq to webp then jpg. */
function toDeployUrl(url: string): string {
  return String(url)
    .replace(/\.hq\.png(?=$|\?)/i, '.webp')
    .replace(/\.png(?=$|\?)/i, '.webp');
}

function toJpgFallback(url: string): string {
  return String(url)
    .replace(/\.webp(?=$|\?)/i, '.jpg')
    .replace(/\.hq\.png(?=$|\?)/i, '.jpg')
    .replace(/\.png(?=$|\?)/i, '.jpg');
}

function isPunchedPixel(r: number, g: number, b: number): boolean {
  for (const p of PUNCH) {
    if (
      Math.abs(r - p.r) <= p.tol &&
      Math.abs(g - p.g) <= p.tol &&
      Math.abs(b - p.b) <= p.tol
    ) {
      return true;
    }
  }
  return false;
}

function punchSand(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return c;
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, c.width, c.height);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    if (isPunchedPixel(d[i], d[i + 1], d[i + 2])) d[i + 3] = 0;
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

  let destX = ((csx0 - sx0) / fullSw) * tilePx;
  let destY = ((csy0 - sy0) / fullSh) * tilePx;
  let destW = ((csx1 - sx0) / fullSw) * tilePx - destX;
  let destH = ((csy1 - sy0) / fullSh) * tilePx - destY;
  destX -= 1;
  destY -= 1;
  destW += 2;
  destH += 2;

  const srcW = csx1 - csx0;
  const srcH = csy1 - csy0;
  const enlarging = srcW < destW * 0.98 || srcH < destH * 0.98;
  ctx.imageSmoothingEnabled = enlarging;
  if (enlarging) ctx.imageSmoothingQuality = 'high';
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
  },

  _loadOne(key: string, url: string): Promise<void> {
    const store = this._images as Map<string, DrawSource>;
    const pending = this._pending as Map<string, Promise<void>>;
    if (store.has(key)) return Promise.resolve();
    const hit = pending.get(key);
    if (hit) return hit;

    const primary = toDeployUrl(url);
    const jpgFb = toJpgFallback(url);
    const cache = (u: string) => {
      const bare = u.split('?')[0];
      const id = bare.match(/\/ortho\/([^/?]+)/i)?.[1] ?? bare;
      return `${u}${u.includes('?') ? '&' : '?'}v=${ORTHO_CACHE}-${id}`;
    };

    const job = (async () => {
      let img: HTMLImageElement;
      try {
        img = await loadImage(cache(primary));
      } catch {
        img = await loadImage(cache(jpgFb));
      }
      const isWebp = /\.webp/i.test(primary.split('?')[0]);
      // WebP already has alpha from ship script; still punch residual beige.
      const punched = punchSand(img);
      if (typeof createImageBitmap === 'function') {
        try {
          store.set(key, await createImageBitmap(punched));
          return;
        } catch {
          /* fall through */
        }
      }
      store.set(key, punched);
      void isWebp;
    })()
      .catch(() => {
        /* missing */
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
    for (const t of this._neighborhoods as OrthoTile[]) {
      if (!intersects(t, tileWest, tileEast, tileSouth, tileNorth)) continue;
      jobs.push(this._loadOne(t.id, t.url));
    }
    return Promise.all(jobs).then(() => undefined);
  },

  createTile(coords: L.Coords, done: L.DoneCallback) {
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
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

        const list = [...(this._neighborhoods as OrthoTile[])].sort((a, b) => {
          const aa = (a.east - a.west) * (a.north - a.south);
          const bb = (b.east - b.west) * (b.north - b.south);
          return bb - aa;
        });

        for (const t of list) {
          if (!intersects(t, tileWest, tileEast, tileSouth, tileNorth)) continue;
          const img = images.get(t.id);
          if (!img) continue;
          drawOrtho(ctx, img, t, tileWest, tileEast, tileSouth, tileNorth, tilePx);
        }
      } catch {
        /* keep empty */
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
    keepBuffer: 3,
    className: 'ortho-grid-layer',
  });
}
