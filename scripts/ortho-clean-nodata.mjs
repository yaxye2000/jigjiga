/**
 * Replace near-black no-data pixels in neighborhood JPGs with sand,
 * then rebuild mosaic.jpg from the cleaned sources.
 */
import sharp from 'sharp'
import fs from 'fs'
import path from 'path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const orthoDir = path.join(__dirname, '..', 'public', 'ortho')
const manPath = path.join(orthoDir, 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))
const BLACK_MAX = 22
const SAND = { r: 214, g: 199, b: 168 } // #d6c7a8

async function cleanFile(srcPath, outPath) {
  const { data, info } = await sharp(srcPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })

  let punched = 0
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] <= BLACK_MAX && data[i + 1] <= BLACK_MAX && data[i + 2] <= BLACK_MAX) {
      data[i] = SAND.r
      data[i + 1] = SAND.g
      data[i + 2] = SAND.b
      data[i + 3] = 255
      punched += 1
    }
  }

  await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .removeAlpha()
    .jpeg({ quality: 85, mozjpeg: true })
    .toFile(outPath)

  return punched
}

for (const t of man.tiles) {
  const jpg = path.join(orthoDir, `${t.id}.jpg`)
  const png = path.join(orthoDir, `${t.id}.png`)
  const src = fs.existsSync(jpg) ? jpg : png
  if (!fs.existsSync(src)) {
    console.warn('skip', t.id)
    continue
  }
  const tmp = path.join(orthoDir, `${t.id}.clean.tmp.jpg`)
  const punched = await cleanFile(src, tmp)
  fs.renameSync(tmp, jpg)
  console.log(`${t.id}: punched ${punched.toLocaleString()} no-data px → ${jpg}`)
}

console.log('Rebuilding mosaic…')
const r = spawnSync(process.execPath, [path.join(__dirname, 'ortho-stitch-mosaic.mjs')], {
  stdio: 'inherit',
  cwd: path.join(__dirname, '..'),
})
process.exit(r.status ?? 1)
