/**
 * Build sharper production JPGs from local .hq.png (gitignored).
 * Max edge 6144 · mozjpeg — fits GitHub/Vercel; much sharper than 4K.
 */
import fs from 'fs'
import path from 'path'
import sharp from 'sharp'

const orthoDir = 'public/ortho'
const MAX_EDGE = 6144
const QUALITY = 88
const ids = ['Dudahiddi', 'Garabcase', 'Kaaraamardha', 'Laaca', 'Qoordheere']

const manPath = path.join(orthoDir, 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))

for (const id of ids) {
  const hq = path.join(orthoDir, `${id}.hq.png`)
  const jpg = path.join(orthoDir, `${id}.jpg`)
  if (!fs.existsSync(hq)) {
    console.error('missing HQ', hq)
    process.exit(1)
  }
  const meta = await sharp(hq, { limitInputPixels: false }).metadata()
  const scale = Math.min(1, MAX_EDGE / Math.max(meta.width, meta.height))
  const w = Math.round(meta.width * scale)
  const h = Math.round(meta.height * scale)

  const buf = await sharp(hq, { limitInputPixels: false })
    .resize(w, h, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .jpeg({ quality: QUALITY, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toBuffer()

  fs.writeFileSync(jpg, buf)
  console.log(
    `${id}.jpg`,
    `${w}x${h}`,
    `${(buf.length / 1e6).toFixed(1)}MB`,
    `(from ${meta.width}x${meta.height} hq)`,
  )

  const tile = man.tiles.find((t) => t.id === id)
  if (tile) {
    tile.url = `/ortho/${id}.jpg`
    tile.width = w
    tile.height = h
  }
}

// Refresh mosaic overview from the new JPGs (simple cover collage in world bounds)
const tiles = man.tiles
const west = Math.min(...tiles.map((t) => t.west))
const east = Math.max(...tiles.map((t) => t.east))
const south = Math.min(...tiles.map((t) => t.south))
const north = Math.max(...tiles.map((t) => t.north))
const worldW = east - west
const worldH = north - south
const mosaicMax = 6144
const mScale = Math.min(mosaicMax / worldW, mosaicMax / worldH)
const mw = Math.round(worldW * mScale)
const mh = Math.round(worldH * mScale)

const base = sharp({
  create: {
    width: mw,
    height: mh,
    channels: 3,
    background: { r: 30, g: 41, b: 59 },
  },
})

const composites = []
for (const t of tiles) {
  const img = path.join(orthoDir, `${t.id}.jpg`)
  const left = Math.round(((t.west - west) / worldW) * mw)
  const top = Math.round(((north - t.north) / worldH) * mh)
  const tw = Math.max(1, Math.round(((t.east - t.west) / worldW) * mw))
  const th = Math.max(1, Math.round(((t.north - t.south) / worldH) * mh))
  const resized = await sharp(img).resize(tw, th, { fit: 'fill' }).toBuffer()
  composites.push({ input: resized, left, top })
}

const mosaicBuf = await base
  .composite(composites)
  .jpeg({ quality: 86, mozjpeg: true })
  .toBuffer()
fs.writeFileSync(path.join(orthoDir, 'mosaic.jpg'), mosaicBuf)
console.log('mosaic.jpg', `${mw}x${mh}`, `${(mosaicBuf.size ?? mosaicBuf.length) / 1e6}`.slice(0, 5) + 'MB')

if (man.mosaic) {
  man.mosaic.url = '/ortho/mosaic.jpg'
  man.mosaic.width = mw
  man.mosaic.height = mh
  man.mosaic.west = west
  man.mosaic.east = east
  man.mosaic.south = south
  man.mosaic.north = north
} else {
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
}

fs.writeFileSync(manPath, JSON.stringify(man, null, 2) + '\n')
console.log('manifest updated')
