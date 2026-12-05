/**
 * Rebuild neighborhood web assets as PNG with alpha (near-black → transparent)
 * so overlapping scenes do not paint sand over real imagery.
 */
import sharp from 'sharp'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const orthoDir = path.join(__dirname, '..', 'public', 'ortho')
const manPath = path.join(orthoDir, 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))
const BLACK_MAX = 20
/** Near-master detail for roof-level zoom (masters are often 7k–14k). */
const NEIGH_MAX = 8192

sharp.cache(false)
sharp.concurrency(1)

for (const t of man.tiles) {
  const pngMaster = path.join(orthoDir, `${t.id}.png`)
  const jpg = path.join(orthoDir, `${t.id}.jpg`)
  const src = fs.existsSync(pngMaster) ? pngMaster : jpg
  if (!fs.existsSync(src)) {
    console.warn('skip', t.id)
    continue
  }
  console.log(`alpha HQ ${t.id}…`)
  const meta = await sharp(src, { limitInputPixels: false }).metadata()
  const w0 = meta.width || 1
  const h0 = meta.height || 1
  const scale = Math.min(1, NEIGH_MAX / Math.max(w0, h0))
  const tw = Math.max(1, Math.round(w0 * scale))
  const th = Math.max(1, Math.round(h0 * scale))

  const { data, info } = await sharp(src, { limitInputPixels: false })
    .resize(tw, th, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  for (let i = 0; i < data.length; i += 4) {
    if (data[i] <= BLACK_MAX && data[i + 1] <= BLACK_MAX && data[i + 2] <= BLACK_MAX) {
      data[i + 3] = 0
    }
  }

  const out = path.join(orthoDir, `${t.id}.hq.png`)
  await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .png({ compressionLevel: 6 })
    .toFile(out)

  t.url = `/ortho/${t.id}.hq.png`
  t.width = info.width
  t.height = info.height
  console.log(`  → ${info.width}×${info.height} (${(fs.statSync(out).size / 1e6).toFixed(1)}MB)`)
}

fs.writeFileSync(manPath, JSON.stringify(man, null, 2))
console.log('Wrote', manPath)
