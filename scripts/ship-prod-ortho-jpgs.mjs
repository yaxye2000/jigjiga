/**
 * Build sharp deployable imagery from local .hq.png:
 * - Punch pipeline sand + flatten-gap beige to alpha
 * - Write WebP (alpha) so beige never ships opaque
 * - Keep JPG fallback flattened only for tools that need it
 */
import fs from 'fs'
import path from 'path'
import sharp from 'sharp'

const orthoDir = 'public/ortho'
const MAX_EDGE = 8192
const WEBP_Q = 82
const ids = ['Dudahiddi', 'Garabcase', 'Kaaraamardha', 'Laaca', 'Qoordheere']

/** Colors that must become transparent (pipeline sand + earth GAP from earlier JPG export). */
const PUNCH = [
  { r: 214, g: 199, b: 168, tol: 14 }, // ortho-presentation sand
  { r: 196, g: 178, b: 148, tol: 10 }, // flatten GAP / mosaic fill
  { r: 195, g: 178, b: 148, tol: 8 },
  { r: 194, g: 177, b: 147, tol: 8 },
]

const manPath = path.join(orthoDir, 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))

function punchRgba(data) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    for (const p of PUNCH) {
      if (
        Math.abs(r - p.r) <= p.tol &&
        Math.abs(g - p.g) <= p.tol &&
        Math.abs(b - p.b) <= p.tol
      ) {
        data[i + 3] = 0
        break
      }
    }
  }
}

for (const id of ids) {
  const hq = path.join(orthoDir, `${id}.hq.png`)
  if (!fs.existsSync(hq)) {
    console.error('missing HQ', hq)
    process.exit(1)
  }
  const meta = await sharp(hq, { limitInputPixels: false }).ensureAlpha().metadata()
  const scale = Math.min(1, MAX_EDGE / Math.max(meta.width, meta.height))
  const w = Math.round(meta.width * scale)
  const h = Math.round(meta.height * scale)

  const { data, info } = await sharp(hq, { limitInputPixels: false })
    .ensureAlpha()
    .resize(w, h, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .raw()
    .toBuffer({ resolveWithObject: true })

  punchRgba(data)

  const webp = path.join(orthoDir, `${id}.webp`)
  const webpBuf = await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .webp({ quality: WEBP_Q, alphaQuality: 90, effort: 4 })
    .toBuffer()
  fs.writeFileSync(webp, webpBuf)

  // JPG fallback (opaque) — real pixels only over dark empty, not sand beige
  const jpg = path.join(orthoDir, `${id}.jpg`)
  const jpgBuf = await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .flatten({ background: { r: 30, g: 41, b: 59 } })
    .jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toBuffer()
  fs.writeFileSync(jpg, jpgBuf)

  console.log(
    id,
    `${w}x${h}`,
    `webp ${(webpBuf.length / 1e6).toFixed(1)}MB`,
    `jpg ${(jpgBuf.length / 1e6).toFixed(1)}MB`,
  )

  const tile = man.tiles.find((t) => t.id === id)
  if (tile) {
    tile.url = `/ortho/${id}.webp`
    tile.width = w
    tile.height = h
  }
}

// Mosaic from punched webps (transparent → slate, not beige)
const tiles = man.tiles
const west = Math.min(...tiles.map((t) => t.west))
const east = Math.max(...tiles.map((t) => t.east))
const south = Math.min(...tiles.map((t) => t.south))
const north = Math.max(...tiles.map((t) => t.north))
const worldW = east - west
const worldH = north - south
const mScale = Math.min(6144 / worldW, 6144 / worldH)
const mw = Math.round(worldW * mScale)
const mh = Math.round(worldH * mScale)

const composites = []
for (const t of tiles) {
  const src = path.join(orthoDir, `${t.id}.webp`)
  const left = Math.round(((t.west - west) / worldW) * mw)
  const top = Math.round(((north - t.north) / worldH) * mh)
  const tw = Math.max(1, Math.round(((t.east - t.west) / worldW) * mw))
  const th = Math.max(1, Math.round(((t.north - t.south) / worldH) * mh))
  composites.push({
    input: await sharp(src)
      .resize(tw, th, { fit: 'fill' })
      .flatten({ background: { r: 30, g: 41, b: 59 } })
      .jpeg({ quality: 85 })
      .toBuffer(),
    left,
    top,
  })
}

const mosaicBuf = await sharp({
  create: {
    width: mw,
    height: mh,
    channels: 3,
    background: { r: 30, g: 41, b: 59 },
  },
})
  .composite(composites)
  .jpeg({ quality: 85, mozjpeg: true })
  .toBuffer()
fs.writeFileSync(path.join(orthoDir, 'mosaic.jpg'), mosaicBuf)
console.log('mosaic.jpg', `${mw}x${mh}`, `${(mosaicBuf.length / 1e6).toFixed(1)}MB`)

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
fs.writeFileSync(manPath, JSON.stringify(man, null, 2) + '\n')
console.log('manifest → webp')
