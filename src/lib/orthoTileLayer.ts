import L from 'leaflet';
import type { OrthoTile } from './orthoBasemap';

/**
 * Empty map chrome — never sand/beige. Outside ortho footprint stays neutral.
 * (Sand baked into JPGs is punched transparent so it cannot cover imagery.)
 */
const EMPTY = '#2a3544';
const ORTHO_CACHE = 'presentation-v4-mosaic-only';

/** Matches scripts/ortho-presentation.mjs sand RGB. */
const SAND_RGB = { r: 214, g: 199, b: 168 };
const SAND_TOL = 22;

type OrthoGridOptions = L.GridLayerOptions & {
  mosaic: OrthoTile | null;
  neighborhoods: OrthoTile[];
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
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

/** Remove baked JPEG sand so it never paints over the map. */
function punchSandToTransparent(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return c;
  ctx.drawImage(img, 0, 0);
  const imageData = ctx.getImageData(0, 0, c.width, c.height);
  const d = imageData.data;
  const { r: sr, g: sg, b: sb } = SAND_RGB;
  for (let i = 0; i < d.length; i += 4) {
    if (
      Math.abs(d[i] - sr) <= SAND_TOL &&
      Math.abs(d[i + 1] - sg) <= SAND_TOL &&
      Math.abs(d[i + 2] - sb) <= SAND_TOL
    ) {
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(imageData, 0, 0);
  return c;
}

function drawOrtho(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement | HTMLImageElement,
  tile: OrthoTile,
  tileWest: number,
  tileEast: number,
  tileSouth: number,
  tileNorth: number,
) {
  const nw = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const nh = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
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

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    csx0,
    csy0,
    csx1 - csx0,
    csy1 - csy0,
    ((csx0 - sx0) / fullSw) * 256,
    ((csy0 - sy0) / fullSh) * 256,
    ((csx1 - sx0) / fullSw) * 256 - ((csx0 - sx0) / fullSw) * 256,
    ((csy1 - sy0) / fullSh) * 256 - ((csy0 - sy0) / fullSh) * 256,
  );
}

/**
 * One stitched mosaic only — no overlapping neighborhood sand rectangles.
 * Sand pixels in the JPEG are transparent; empty areas use neutral EMPTY.
 */
const OrthoMosaicGrid = L.GridLayer.extend({
  initialize(options: OrthoGridOptions) {
    // @ts-expect-error Leaflet extend
    L.GridLayer.prototype.initialize.call(this, options);
    this._mosaic = options.mosaic;
    this._neighborhoods = options.neighborhoods ?? [];
    this._images = new Map<string, HTMLCanvasElement>();
    this._ready = null as Promise<void> | null;
  },

  _ensureImages(): Promise<void> {
    if (this._ready) return this._ready as Promise<void>;
    const jobs: Promise<void>[] = [];
    const store = this._images as Map<string, HTMLCanvasElement>;
    const mosaic = this._mosaic as OrthoTile | null;
    const neighborhoods = this._neighborhoods as OrthoTile[];

    if (mosaic) {
      const url = `${mosaic.url}?v=${ORTHO_CACHE}-${mosaic.width ?? 0}x${mosaic.height ?? 0}`;
      jobs.push(
        loadImage(url)
          .then((img) => {
            store.set('__mosaic__', punchSandToTransparent(img));
          })
          .catch(() => {
            /* skip */
          }),
      );
    }

    // Fallback only if mosaic missing — still punch sand so rects cannot cover.
    for (const t of neighborhoods) {
      const url = `${t.url}?v=${ORTHO_CACHE}-${t.width ?? 0}x${t.height ?? 0}`;
      jobs.push(
        loadImage(url)
          .then((img) => {
            store.set(t.id, punchSandToTransparent(img));
          })
          .catch(() => {
            /* skip */
          }),
      );
    }

    this._ready = Promise.all(jobs).then(() => undefined);
    return this._ready;
  },

  createTile(coords: L.Coords, done: L.DoneCallback) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      setTimeout(() => done(undefined, canvas), 0);
      return canvas;
    }
    ctx.fillStyle = EMPTY;
    ctx.fillRect(0, 0, 256, 256);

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
        const images = this._images as Map<string, HTMLCanvasElement>;
        const mosaic = this._mosaic as OrthoTile | null;
        const mImg = images.get('__mosaic__');

        if (mosaic && mImg) {
          drawOrtho(ctx, mImg, mosaic, tileWest, tileEast, tileSouth, tileNorth);
        } else {
          for (const t of this._neighborhoods as OrthoTile[]) {
            if (!intersects(t, tileWest, tileEast, tileSouth, tileNorth)) continue;
            const img = images.get(t.id);
            if (!img) continue;
            drawOrtho(ctx, img, t, tileWest, tileEast, tileSouth, tileNorth);
          }
        }
      } catch {
        /* keep empty */
      }
      finish();
    };

    this._ensureImages().then(paint).catch(finish);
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
    tileSize: 256,
    minZoom: 0,
    maxZoom,
    opacity: 1,
    pane: 'orthoPane',
    updateWhenIdle: false,
    keepBuffer: 3,
    className: 'ortho-grid-layer',
  });
}
