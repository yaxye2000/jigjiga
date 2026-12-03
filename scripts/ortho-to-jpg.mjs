import sharp from 'sharp'
import fs from 'fs'
import path from 'path'

const dir = 'public/ortho'
const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.png'))

for (const f of files) {
  const src = path.join(dir, f)
  const dest = src.replace(/\.png$/i, '.jpg')
  const buf = await sharp(src).jpeg({ quality: 82, mozjpeg: true }).toBuffer()
  fs.writeFileSync(dest, buf)
  console.log(f, '->', path.basename(dest), `${(buf.length / 1e6).toFixed(1)}MB`)
}

const manPath = path.join(dir, 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))
for (const t of man.tiles) t.url = t.url.replace(/\.png$/i, '.jpg')
fs.writeFileSync(manPath, JSON.stringify(man, null, 2))
console.log('manifest updated')
