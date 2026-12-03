import L from 'leaflet';
import type { OrthoTile } from './orthoBasemap';

type OrthoGridOptions = L.GridLayerOptions & { mosaic: OrthoTile };

/**
 * Client-side tile grid sampling the Adindan mosaic JPEG.
 * Replaces a single ImageOverlay so zoom stays sharp without black rectangles.
 * Prebuilt XYZ under /tiles/{z}/{x}/{y}.jpg still takes precedence when present.
 */
const OrthoMosaicGrid = L.GridLayer.extend({
  initialize(options: OrthoGridOptions) {
    // @ts-expect-error Leaflet extend
    L.GridLayer.prototype.initialize.call(this, options);
    this._mosaic = options.mosaic;
    this._img = new Image();
    this._img.decoding = 'async';
    this._img.crossOrigin = 'anonymous';
    this._img.src = `${options.mosaic.url}?v=${options.mosaic.width ?? 0}x${options.mosaic.height ?? 0}`;
  },

  createTile(coords: L.Coords, done: L.DoneCallback) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setTimeout(() => done(undefined, canvas), 0);
      return canvas;
    }
    ctx.fillStyle = '#d6c7a8';
    ctx.fillRect(0, 0, 256, 256);

    const mosaic = this._mosaic as OrthoTile;
    const img = this._img as HTMLImageElement;
    const worldW = mosaic.east - mosaic.west;
    const worldH = mosaic.north - mosaic.south;

    const paint = () => {
      try {
        const b = (this as L.GridLayer & {
          _tileCoordsToBounds: (c: L.Coords) => L.LatLngBounds;
        })._tileCoordsToBounds(coords);
        const tileWest = b.getWest();
        const tileEast = b.getEast();
        const tileSouth = b.getSouth();
        const tileNorth = b.getNorth();

        if (
          tileEast < mosaic.west ||
          tileWest > mosaic.east ||
          tileNorth < mosaic.south ||
          tileSouth > mosaic.north ||
          !img.naturalWidth
        ) {
          done(undefined, canvas);
          return;
        }

        const sx0 = ((tileWest - mosaic.west) / worldW) * img.naturalWidth;
        const sx1 = ((tileEast - mosaic.west) / worldW) * img.naturalWidth;
        const sy0 = ((mosaic.north - tileNorth) / worldH) * img.naturalHeight;
        const sy1 = ((mosaic.north - tileSouth) / worldH) * img.naturalHeight;

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx0, sy0, sx1 - sx0, sy1 - sy0, 0, 0, 256, 256);
      } catch {
        /* sand fill */
      }
      done(undefined, canvas);
    };

    if (img.complete && img.naturalWidth > 0) {
      setTimeout(paint, 0);
    } else {
      img.addEventListener('load', paint, { once: true });
      img.addEventListener(
        'error',
        () => done(new Error('ortho mosaic failed'), canvas),
        { once: true },
      );
    }
    return canvas;
  },
});

export function createOrthoMosaicGridLayer(
  mosaic: OrthoTile,
  maxZoom: number,
): L.GridLayer {
  return new (OrthoMosaicGrid as unknown as {
    new (opts: OrthoGridOptions): L.GridLayer;
  })({
    mosaic,
    tileSize: 256,
    minZoom: 0,
    maxZoom,
    opacity: 1,
    pane: 'orthoPane',
    updateWhenIdle: false,
    keepBuffer: 2,
  });
}
