/**
 * Presentation ortho pipeline:
 * 1) Resize PNG masters → HQ web JPGs (max edge 4096), punch near-black → sand
 * 2) Stitch sand-backed mosaic (6144)
 * 3) Write tiles/manifest.json with available=false (canvas GridLayer uses HQ JPGs;
 *    XYZ optional via npm run tiles after validating CRS.Simple indices).
 *
 * Usage: npm run ortho:presentation
 */
import sharp from 'sharp'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const orthoDir = path.join(root, 'public', 'ortho')
const tilesDir = path.join(root, 'public', 'tiles')
const manPath = path.join(orthoDir, 'manifest.json')

const BLACK_MAX = 20
const SAND = { r: 214, g: 199, b: 168 }
const NEIGH_MAX = 4096
const MOSAIC_MAX = 6144
const TILE = 256
const MIN_Z = 9
const MAX_Z = 13

sharp.cache(false)
sharp.concurrency(1)

const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))

async function punchBlackToSand(rawBuf, width, height) {
  const { data, info } = await sharp(rawBuf, {
    raw: { width, height, channels: 4 },
  })
    .raw()
    .toBuffer({ resolveWithObject: true })

  for (let i = 0; i < data.length; i += 4) {
    if (data[i] <= BLACK_MAX && data[i + 1] <= BLACK_MAX && data[i + 2] <= BLACK_MAX) {
      data[i] = SAND.r
      data[i + 1] = SAND.g
      data[i + 2] = SAND.b
      data[i + 3] = 255
    }
  }
  return { data, info }
}

async function buildNeighborhoodJpg(t) {
  const png = path.join(orthoDir, `${t.id}.png`)
  const jpg = path.join(orthoDir, `${t.id}.jpg`)
  const src = fs.existsSync(png) ? png : jpg
  if (!fs.existsSync(src)) {
    console.warn('skip missing', t.id)
    return null
  }

  console.log(`  HQ ${t.id} from ${path.basename(src)}…`)
  const meta = await sharp(src, { limitInputPixels: false }).metadata()
  const w0 = meta.width || 1
  const h0 = meta.height || 1
  const scale = Math.min(1, NEIGH_MAX / Math.max(w0, h0))
  const tw = Math.max(1, Math.round(w0 * scale))
  const th = Math.max(1, Math.round(h0 * scale))

  const resized = await sharp(src, { limitInputPixels: false })
    .resize(tw, th, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  const punched = await punchBlackToSand(resized.data, resized.info.width, resized.info.height)
  const outJpg = path.join(orthoDir, `${t.id}.jpg`)
  await sharp(punched.data, {
    raw: { width: punched.info.width, height: punched.info.height, channels: 4 },
  })
    .removeAlpha()
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(outJpg)

  t.url = `/ortho/${t.id}.jpg`
  t.width = punched.info.width
  t.height = punched.info.height
  const st = fs.statSync(outJpg)
  console.log(`    → ${tw}×${th} (${(st.size / 1e6).toFixed(1)}MB)`)
  return t
}

console.log('1/3 Neighborhood HQ JPGs…')
for (const t of man.tiles) {
  await buildNeighborhoodJpg(t)
}

console.log('2/3 Mosaic stitch…')
const west = Math.min(...man.tiles.map((t) => t.west))
const east = Math.max(...man.tiles.map((t) => t.east))
const south = Math.min(...man.tiles.map((t) => t.south))
const north = Math.max(...man.tiles.map((t) => t.north))
const widthM = east - west
const heightM = north - south
const aspect = widthM / heightM
let mw
let mh
if (aspect >= 1) {
  mw = MOSAIC_MAX
  mh = Math.max(1, Math.round(MOSAIC_MAX / aspect))
} else {
  mh = MOSAIC_MAX
  mw = Math.max(1, Math.round(MOSAIC_MAX * aspect))
}
const mppX = widthM / mw
const mppY = heightM / mh

const composites = []
for (const t of man.tiles) {
  const src = path.join(orthoDir, `${t.id}.jpg`)
  if (!fs.existsSync(src)) continue
  const tw = Math.max(1, Math.round((t.east - t.west) / mppX))
  const th = Math.max(1, Math.round((t.north - t.south) / mppY))
  const left = Math.max(0, Math.min(mw - 1, Math.round((t.west - west) / mppX)))
  const top = Math.max(0, Math.min(mh - 1, Math.round((north - t.north) / mppY)))
  const buf = await sharp(src).resize(tw, th, { fit: 'fill' }).jpeg({ quality: 88 }).toBuffer()
  composites.push({ input: buf, left, top })
  console.log(`  mosaic place ${t.id} @ ${left},${top} ${tw}x${th}`)
}

const mosaicPath = path.join(orthoDir, 'mosaic.jpg')
await sharp({
  create: { width: mw, height: mh, channels: 3, background: SAND },
})
  .composite(composites)
  .jpeg({ quality: 88, mozjpeg: true })
  .toFile(mosaicPath)

man.mosaic = {
  id: 'mosaic',
  url: '/ortho/mosaic.jpg',
  west,
  east,
  south,
  north,
  width: mw,
  height: mh,
}
fs.writeFileSync(manPath, JSON.stringify(man, null, 2))
console.log(`  mosaic ${mw}×${mh} (${(fs.statSync(mosaicPath).size / 1e6).toFixed(1)}MB)`)

console.log('3/3 Tile manifest (GridLayer primary)…')
fs.mkdirSync(tilesDir, { recursive: true })
fs.writeFileSync(
  path.join(tilesDir, 'manifest.json'),
  JSON.stringify(
    {
      available: false,
      crs: 'EPSG:20138',
      urlTemplate: '/tiles/{z}/{x}/{y}.jpg',
      minZoom: MIN_Z,
      maxZoom: MAX_Z,
      tileSize: TILE,
      bounds: { west, east, south, north },
      note: 'Map uses HQ neighborhood canvas grid. Run npm run tiles to enable XYZ.',
    },
    null,
    2,
  ),
)
console.log('Presentation ortho ready.')
