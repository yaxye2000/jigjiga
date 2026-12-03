import L from 'leaflet';
import type { OrthoTile } from './orthoBasemap';

const SAND = '#d6c7a8';
/** Bump when HQ presentation orthos are rebuilt. */
const ORTHO_CACHE = 'presentation-v2-alpha';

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

function drawNeighborhood(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  tile: OrthoTile,
  tileWest: number,
  tileEast: number,
  tileSouth: number,
  tileNorth: number,
) {
  const worldW = tile.east - tile.west;
  const worldH = tile.north - tile.south;
  if (worldW <= 0 || worldH <= 0 || !img.naturalWidth) return;

  const sx0 = ((tileWest - tile.west) / worldW) * img.naturalWidth;
  const sx1 = ((tileEast - tile.west) / worldW) * img.naturalWidth;
  const sy0 = ((tile.north - tileNorth) / worldH) * img.naturalHeight;
  const sy1 = ((tile.north - tileSouth) / worldH) * img.naturalHeight;

  const fullSw = sx1 - sx0;
  const fullSh = sy1 - sy0;
  if (fullSw <= 0 || fullSh <= 0) return;

  const csx0 = Math.max(0, sx0);
  const csy0 = Math.max(0, sy0);
  const csx1 = Math.min(img.naturalWidth, sx1);
  const csy1 = Math.min(img.naturalHeight, sy1);
  if (csx1 <= csx0 || csy1 <= csy0) return;

  const dLeft = ((csx0 - sx0) / fullSw) * 256;
  const dRight = ((csx1 - sx0) / fullSw) * 256;
  const dTop = ((csy0 - sy0) / fullSh) * 256;
  const dBottom = ((csy1 - sy0) / fullSh) * 256;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    csx0,
    csy0,
    csx1 - csx0,
    csy1 - csy0,
    dLeft,
    dTop,
    dRight - dLeft,
    dBottom - dTop,
  );
}

/**
 * Canvas grid compositing HQ neighborhood orthos (Adindan metres).
 * Sand fill only where no neighborhood covers the tile.
 */
const OrthoMosaicGrid = L.GridLayer.extend({
  initialize(options: OrthoGridOptions) {
    // @ts-expect-error Leaflet extend
    L.GridLayer.prototype.initialize.call(this, options);
    this._mosaic = options.mosaic;
    this._neighborhoods = options.neighborhoods ?? [];
    this._images = new Map<string, HTMLImageElement>();
    this._ready = null as Promise<void> | null;
  },

  _ensureImages(): Promise<void> {
    if (this._ready) return this._ready as Promise<void>;
    const jobs: Promise<void>[] = [];
    const neighborhoods = this._neighborhoods as OrthoTile[];
    const mosaic = this._mosaic as OrthoTile | null;

    // Prefer sharper neighborhood masters over the overview mosaic.
    for (const t of neighborhoods) {
      const url = `${t.url}?v=${ORTHO_CACHE}-${t.width ?? 0}x${t.height ?? 0}`;
      jobs.push(
        loadImage(url)
          .then((img) => {
            (this._images as Map<string, HTMLImageElement>).set(t.id, img);
          })
          .catch(() => {
            /* skip */
          }),
      );
    }

    if (mosaic) {
      const url = `${mosaic.url}?v=${ORTHO_CACHE}-${mosaic.width ?? 0}x${mosaic.height ?? 0}`;
      jobs.push(
        loadImage(url)
          .then((img) => {
            (this._images as Map<string, HTMLImageElement>).set('__mosaic__', img);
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
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      setTimeout(() => done(undefined, canvas), 0);
      return canvas;
    }
    ctx.fillStyle = SAND;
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

        const images = this._images as Map<string, HTMLImageElement>;
        const neighborhoods = this._neighborhoods as OrthoTile[];
        let drew = false;

        for (const t of neighborhoods) {
          if (!intersects(t, tileWest, tileEast, tileSouth, tileNorth)) continue;
          const img = images.get(t.id);
          if (!img) continue;
          drawNeighborhood(ctx, img, t, tileWest, tileEast, tileSouth, tileNorth);
          drew = true;
        }

        if (!drew) {
          const mosaic = this._mosaic as OrthoTile | null;
          const mImg = images.get('__mosaic__');
          if (mosaic && mImg) {
            drawNeighborhood(ctx, mImg, mosaic, tileWest, tileEast, tileSouth, tileNorth);
          }
        }
      } catch {
        /* keep sand */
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
