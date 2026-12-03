/**
 * Stitch neighborhood orthos into one mosaic.jpg.
 * Near-black no-data pixels are made transparent so gaps stay sand, not black voids.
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

const BLACK_MAX = 18 // treat RGB <= this as no-data
const SAND = { r: 203, g: 184, b: 146 }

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

/** Resize and punch near-black to alpha=0 so composite does not paint voids. */
async function prepareTile(src, tw, th) {
  const { data, info } = await sharp(src)
    .resize(tw, th, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  for (let i = 0; i < data.length; i += 4) {
    if (data[i] <= BLACK_MAX && data[i + 1] <= BLACK_MAX && data[i + 2] <= BLACK_MAX) {
      data[i + 3] = 0
    }
  }

  return sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png()
    .toBuffer()
}

const composites = []
for (const t of tiles) {
  // Prefer JPG overviews for speed; PNG masters if JPG missing.
  const jpg = path.join(orthoDir, `${t.id}.jpg`)
  const png = path.join(orthoDir, `${t.id}.png`)
  const src = fs.existsSync(jpg) ? jpg : png
  if (!fs.existsSync(src)) {
    console.warn('skip missing', t.id)
    continue
  }
  const tw = Math.max(1, Math.round((t.east - t.west) / mppX))
  const th = Math.max(1, Math.round((t.north - t.south) / mppY))
  const left = Math.max(0, Math.round((t.west - west) / mppX))
  const top = Math.max(0, Math.round((north - t.north) / mppY))
  const buf = await prepareTile(src, tw, th)
  composites.push({ input: buf, left, top })
  console.log(`  ${t.id} @ ${left},${top} ${tw}x${th} (${path.basename(src)})`)
}

const outPath = path.join(orthoDir, 'mosaic.jpg')
await sharp({
  create: {
    width: mw,
    height: mh,
    channels: 3,
    background: SAND,
  },
})
  .composite(composites)
  .jpeg({ quality: 82, mozjpeg: true })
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
