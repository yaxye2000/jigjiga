/**
 * Stitch all public/ortho neighborhood images into one mosaic.jpg.
 * One Leaflet ImageOverlay = full coverage without stacked black tiles.
 */
import sharp from 'sharp'
import fs from 'fs'
import path from 'path'

const orthoDir = path.join('public', 'ortho')
const manPath = path.join(orthoDir, 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))
const tiles = man.tiles
if (!tiles?.length) {
  console.error('no tiles in manifest')
  process.exit(1)
}

const west = Math.min(...tiles.map((t) => t.west))
const east = Math.max(...tiles.map((t) => t.east))
const south = Math.min(...tiles.map((t) => t.south))
const north = Math.max(...tiles.map((t) => t.north))
const widthM = east - west
const heightM = north - south

const MAX_EDGE = 4096
const aspect = widthM / heightM
let mw
let mh
if (aspect >= 1) {
  mw = MAX_EDGE
  mh = Math.max(1, Math.round(MAX_EDGE / aspect))
} else {
  mh = MAX_EDGE
  mw = Math.max(1, Math.round(MAX_EDGE * aspect))
}
const mppX = widthM / mw
const mppY = heightM / mh

console.log(
  `mosaic bounds W${west.toFixed(0)}–E${east.toFixed(0)} S${south.toFixed(0)}–N${north.toFixed(0)}`,
)
console.log(`mosaic pixels ${mw}x${mh}`)

// Paint onto transparent canvas, neighborhoods overlaid in stable order.
const composites = []
for (const t of tiles) {
  const png = path.join(orthoDir, `${t.id}.png`)
  const jpg = path.join(orthoDir, `${t.id}.jpg`)
  const src = fs.existsSync(png) ? png : jpg
  if (!fs.existsSync(src)) {
    console.warn('skip missing', t.id)
    continue
  }
  const tw = Math.max(1, Math.round((t.east - t.west) / mppX))
  const th = Math.max(1, Math.round((t.north - t.south) / mppY))
  const left = Math.round((t.west - west) / mppX)
  const top = Math.round((north - t.north) / mppY)
  const buf = await sharp(src)
    .resize(tw, th, { fit: 'fill' })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer()
  composites.push({ input: buf, left, top })
  console.log(`  ${t.id} @ ${left},${top} ${tw}x${th}`)
}

const outPath = path.join(orthoDir, 'mosaic.jpg')
await sharp({
  create: {
    width: mw,
    height: mh,
    channels: 3,
    background: { r: 203, g: 184, b: 146 },
  },
})
  .composite(composites)
  .jpeg({ quality: 78, mozjpeg: true })
  .toFile(outPath)

const st = fs.statSync(outPath)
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
console.log(`wrote ${outPath} (${(st.size / 1e6).toFixed(1)}MB)`)
