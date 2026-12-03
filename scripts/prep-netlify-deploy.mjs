import sharp from 'sharp'
import fs from 'fs'
import path from 'path'

const outDir = 'deploy-dist'
fs.rmSync(outDir, { recursive: true, force: true })
fs.cpSync('dist', outDir, { recursive: true })

const files = [
  'Dudahiddi.png',
  'Laaca.png',
  'Qoordheere.png',
  'Garabcase.png',
  'Kaaraamardha.png',
]

for (const f of files) {
  const src = path.join(outDir, 'ortho', f)
  if (!fs.existsSync(src)) {
    console.error('missing', src)
    process.exit(1)
  }
  const dest = src.replace(/\.png$/i, '.jpg')
  let quality = 82
  let buf
  for (;;) {
    buf = await sharp(src).jpeg({ quality, mozjpeg: true }).toBuffer()
    const mb = buf.length / 1e6
    console.log(f, `q${quality}`, `${mb.toFixed(1)}MB`)
    if (buf.length < 95e6 || quality <= 55) break
    quality -= 8
  }
  fs.writeFileSync(dest, buf)
  fs.unlinkSync(src)
}

const manPath = path.join(outDir, 'ortho', 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))
for (const t of man.tiles) t.url = t.url.replace(/\.png$/i, '.jpg')
fs.writeFileSync(manPath, JSON.stringify(man, null, 2))

for (const f of fs.readdirSync(path.join(outDir, 'ortho'))) {
  if (/\.(aux\.xml|wld)$/i.test(f)) fs.unlinkSync(path.join(outDir, 'ortho', f))
}

function walk(d) {
  let s = 0
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    s += e.isDirectory() ? walk(p) : fs.statSync(p).size
  }
  return s
}

console.log('TOTAL_MB', (walk(outDir) / 1e6).toFixed(1))
