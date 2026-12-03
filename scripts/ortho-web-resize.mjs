/**
 * Rebuild public/ortho/*.jpg at a GPU-safe size for Leaflet ImageOverlay.
 * Geographic bounds in manifest.json stay the same; only pixel size changes.
 */
import sharp from 'sharp'
import fs from 'fs'
import path from 'path'

const orthoDir = path.join('public', 'ortho')
const MAX_EDGE = 4096
const names = ['Dudahiddi', 'Laaca', 'Qoordheere', 'Garabcase', 'Kaaraamardha']

const manPath = path.join(orthoDir, 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))

for (const name of names) {
  const png = path.join(orthoDir, `${name}.png`)
  const jpg = path.join(orthoDir, `${name}.jpg`)
  const src = fs.existsSync(png) ? png : jpg
  if (!fs.existsSync(src)) {
    console.error('missing source', name)
    process.exit(1)
  }

  const image = sharp(src).rotate()
  const meta = await image.metadata()
  const w = meta.width ?? 0
  const h = meta.height ?? 0
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h))
  const tw = Math.max(1, Math.round(w * scale))
  const th = Math.max(1, Math.round(h * scale))

  const buf = await sharp(src)
    .resize(tw, th, { fit: 'fill' })
    .jpeg({ quality: 78, mozjpeg: true })
    .toBuffer()

  fs.writeFileSync(jpg, buf)

  const tile = man.tiles.find((t) => t.id === name)
  if (tile) {
    tile.width = tw
    tile.height = th
    tile.url = `/ortho/${name}.jpg`
  }

  console.log(
    `${name}: ${w}x${h} -> ${tw}x${th} (${(buf.length / 1e6).toFixed(1)}MB)`,
  )
}

fs.writeFileSync(manPath, JSON.stringify(man, null, 2))
console.log('manifest updated')
