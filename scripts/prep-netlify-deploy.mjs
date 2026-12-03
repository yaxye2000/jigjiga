import fs from 'fs'
import path from 'path'
import sharp from 'sharp'

const outDir = 'deploy-dist'
fs.rmSync(outDir, { recursive: true, force: true })
fs.cpSync('dist', outDir, { recursive: true })

const orthoDir = path.join(outDir, 'ortho')
const names = ['Dudahiddi', 'Laaca', 'Qoordheere', 'Garabcase', 'Kaaraamardha']

for (const name of names) {
  const jpg = path.join(orthoDir, `${name}.jpg`)
  const png = path.join(orthoDir, `${name}.png`)

  if (fs.existsSync(jpg)) {
    console.log(`${name}.jpg already present`, `${(fs.statSync(jpg).size / 1e6).toFixed(1)}MB`)
  } else if (fs.existsSync(png)) {
    let quality = 82
    let buf
    for (;;) {
      buf = await sharp(png).jpeg({ quality, mozjpeg: true }).toBuffer()
      console.log(`${name}.png -> jpg q${quality}`, `${(buf.length / 1e6).toFixed(1)}MB`)
      if (buf.length < 95e6 || quality <= 55) break
      quality -= 8
    }
    fs.writeFileSync(jpg, buf)
  } else {
    console.error(`missing ortho for ${name}`)
    process.exit(1)
  }

  if (fs.existsSync(png)) fs.unlinkSync(png)
}

const manPath = path.join(orthoDir, 'manifest.json')
const man = JSON.parse(fs.readFileSync(manPath, 'utf8'))
for (const t of man.tiles) t.url = t.url.replace(/\.png$/i, '.jpg')
fs.writeFileSync(manPath, JSON.stringify(man, null, 2))

for (const f of fs.readdirSync(orthoDir)) {
  if (/\.(aux\.xml|wld|png)$/i.test(f)) fs.unlinkSync(path.join(orthoDir, f))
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
