/**
 * Build an XYZ tile pyramid for the Adindan mosaic (EPSG:20138 metre CRS).
 *
 * Preferred: GDAL (gdal_translate + gdal2tiles / gdalwarp).
 * Fallback: Node canvas slice of public/ortho/mosaic.jpg into public/tiles/{z}/{x}/{y}.jpg
 *
 * Usage:
 *   node scripts/build-ortho-tiles.mjs
 *   npm run tiles
 *
 * Leaflet TileLayer uses the same Simple/Adindan CRS as MapCanvas
 * (lat = northing, lng = easting). Tile indices follow CRS.Simple:
 *   world bounds = mosaic west/south/east/north in metres
 *   resolution[z] matches ADINDAN_METRE_RESOLUTIONS[z]
 */

import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const mosaicPath = join(root, 'public', 'ortho', 'mosaic.jpg');
const orthoManifestPath = join(root, 'public', 'ortho', 'manifest.json');
const outRoot = join(root, 'public', 'tiles');

const RESOLUTIONS = [
  8192, 4096, 2048, 1024, 512, 256, 128, 64, 32, 16, 8, 4, 2, 1, 0.5, 0.25, 0.125, 0.0625,
];
const TILE = 256;
/** Keep pyramid modest for static hosting; mosaic GridLayer covers deeper zoom. */
const MIN_Z = 9;
const MAX_Z = 12;

function loadBounds() {
  const m = JSON.parse(readFileSync(orthoManifestPath, 'utf8'));
  const b = m.mosaic ?? m.tiles?.[0];
  if (!b) throw new Error('ortho/manifest.json missing mosaic bounds');
  return {
    west: b.west,
    east: b.east,
    south: b.south,
    north: b.north,
  };
}

function writeManifest(bounds) {
  const manifest = {
    available: true,
    crs: 'EPSG:20138',
    urlTemplate: '/tiles/{z}/{x}/{y}.jpg',
    minZoom: MIN_Z,
    maxZoom: MAX_Z,
    tileSize: TILE,
    bounds,
    note: 'Adindan metre CRS — same resolutions as src/lib/adindan.ts',
  };
  mkdirSync(outRoot, { recursive: true });
  writeFileSync(join(outRoot, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('Wrote', join(outRoot, 'manifest.json'));
  return manifest;
}

function tryGdal(bounds) {
  const gdal = spawnSync('gdalinfo', ['--version'], { encoding: 'utf8' });
  if (gdal.status !== 0) return false;

  console.log('GDAL detected — building GeoTIFF + XYZ…');
  const vrt = join(outRoot, '_mosaic.vrt');
  const tif = join(outRoot, '_mosaic.tif');
  mkdirSync(outRoot, { recursive: true });

  // Georeference mosaic JPEG in Adindan metres (north-up).
  const translate = spawnSync(
    'gdal_translate',
    [
      '-of',
      'GTiff',
      '-a_ullr',
      String(bounds.west),
      String(bounds.north),
      String(bounds.east),
      String(bounds.south),
      '-a_srs',
      'EPSG:20138',
      mosaicPath,
      tif,
    ],
    { encoding: 'utf8' },
  );
  if (translate.status !== 0) {
    console.warn(translate.stderr || translate.stdout);
    return false;
  }

  const tiles = spawnSync(
    'gdal2tiles.py',
    [
      '-p',
      'raster',
      '-z',
      `${MIN_Z}-${MAX_Z}`,
      '--tilesize',
      String(TILE),
      '--processes',
      '2',
      tif,
      outRoot,
    ],
    { encoding: 'utf8' },
  );
  if (tiles.status !== 0) {
    console.warn('gdal2tiles failed; trying Node fallback.\n', tiles.stderr || tiles.stdout);
    return false;
  }
  writeManifest(bounds);
  console.log('GDAL XYZ tiles ready under public/tiles');
  return true;
}

async function nodeSlice(bounds) {
  if (!existsSync(mosaicPath)) {
    throw new Error(`Missing ${mosaicPath}`);
  }

  let sharp;
  try {
    const require = createRequire(import.meta.url);
    sharp = require('sharp');
  } catch {
    console.warn(
      'sharp not installed. Run: npm i -D sharp\nWriting tiles/manifest.json only (ImageOverlay fallback remains).',
    );
    writeManifest({ ...bounds, available: false });
    // Still write a stub manifest that loadTileManifest will treat as available:false
    writeFileSync(
      join(outRoot, 'manifest.json'),
      JSON.stringify(
        {
          available: false,
          crs: 'EPSG:20138',
          urlTemplate: '/tiles/{z}/{x}/{y}.jpg',
          minZoom: MIN_Z,
          maxZoom: MAX_Z,
          tileSize: TILE,
          bounds,
          note: 'Run npm i -D sharp && npm run tiles (or install GDAL) to generate the pyramid.',
        },
        null,
        2,
      ),
    );
    return;
  }

  const meta = await sharp(mosaicPath).metadata();
  const imgW = meta.width;
  const imgH = meta.height;
  if (!imgW || !imgH) throw new Error('Could not read mosaic dimensions');

  const worldW = bounds.east - bounds.west;
  const worldH = bounds.north - bounds.south;
  console.log(`Slicing mosaic ${imgW}×${imgH} → tiles z${MIN_Z}–${MAX_Z}`);

  mkdirSync(outRoot, { recursive: true });
  let written = 0;

  for (let z = MIN_Z; z <= MAX_Z; z++) {
    const res = RESOLUTIONS[z];
    if (!res) continue;
    const tileWorld = TILE * res;
    const x0 = Math.floor(bounds.west / tileWorld);
    const x1 = Math.floor((bounds.east - 1e-6) / tileWorld);
    // Leaflet Simple: y increases north; tile row from north edge.
    const y0 = Math.floor((-bounds.north) / tileWorld);
    const y1 = Math.floor((-bounds.south - 1e-6) / tileWorld);

    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const tileWest = x * tileWorld;
        const tileNorth = -y * tileWorld;
        const tileEast = tileWest + tileWorld;
        const tileSouth = tileNorth - tileWorld;

        // Source pixel crop in mosaic image space
        const px0 = ((tileWest - bounds.west) / worldW) * imgW;
        const px1 = ((tileEast - bounds.west) / worldW) * imgW;
        const py0 = ((bounds.north - tileNorth) / worldH) * imgH;
        const py1 = ((bounds.north - tileSouth) / worldH) * imgH;

        const left = Math.max(0, Math.floor(px0));
        const top = Math.max(0, Math.floor(py0));
        const right = Math.min(imgW, Math.ceil(px1));
        const bottom = Math.min(imgH, Math.ceil(py1));
        const width = right - left;
        const height = bottom - top;
        if (width < 1 || height < 1) continue;

        const outDir = join(outRoot, String(z), String(x));
        mkdirSync(outDir, { recursive: true });
        const outFile = join(outDir, `${y}.jpg`);

        // Extract + resize into 256 canvas with letterbox for edge tiles
        const extractW = width;
        const extractH = height;
        const buf = await sharp(mosaicPath)
          .extract({ left, top, width: extractW, height: extractH })
          .resize(TILE, TILE, { fit: 'fill' })
          .jpeg({ quality: 82, mozjpeg: true })
          .toBuffer();
        writeFileSync(outFile, buf);
        written += 1;
      }
    }
    console.log(`  z=${z} done`);
  }

  writeManifest(bounds);
  console.log(`Wrote ${written} tiles under public/tiles`);
}

const bounds = loadBounds();
if (!existsSync(mosaicPath)) {
  console.error('Missing mosaic:', mosaicPath);
  process.exit(1);
}

if (!tryGdal(bounds)) {
  await nodeSlice(bounds);
}
