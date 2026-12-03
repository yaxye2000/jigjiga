# Jigjiga Address Intelligence

Leadership briefing map for **Jigjiga** (Somali Region): Adindan imagery + searchable **Dudahiddi** matched parcels. Built for **Netlify** static hosting.

## What leaders see

- **Imagery:** five neighborhoods in **EPSG:20138** (HQ web orthos from PNG masters; canvas grid, no WGS84 reproject)
- **Registry parcels:** Dudahiddi pilot only (`MATCHED` from source — not simulated verification)
- **Cartography:** outline parcels, thin roads — ortho stays visible
- **District jumps**, honest coverage banner, CSV / GeoJSON export

## Data (CRS unchanged)

| File | Role |
|------|------|
| `public/dudahid_matched.geojson.gz` | Matched Dudahiddi parcels (registry pilot) |
| `public/centerline.geojson.gz` | Road centerlines |
| `public/blocks.geojson.gz` | Urban blocks from road faces |
| `public/ortho/manifest.json` + JPGs | Neighborhood ortho + city mosaic |
| `public/tiles/` (optional) | XYZ pyramid from `npm run tiles` |

Coordinates stay in **Adindan / UTM 38N (EPSG:20138)**. Layers are **not** reprojected to WGS84.

Multi-neighborhood scale path: `src/lib/neighborhoodRegistry.ts` — add a matched extract and set `loadInApp: true`. Optional PostGIS / service API hooks live in `SCALE_BACKEND` (null until agencies connect).

## Local

```bash
npm install
npm run dev
```

Rebuild presentation orthos:

```bash
npm run ortho:presentation   # HQ JPG + mosaic
npm run ortho:alpha          # transparent HQ PNGs (best map quality)
```


## Build / Netlify

```bash
npm run build
```

- Build command: `npm run build`
- Publish directory: `dist`
- Site: `jigjiga-addressing` (do not overwrite other Netlify sites)
- Prefer GitHub → Netlify auto-deploy when credits allow
- Optional PII protection: Netlify **Password Protection** or **Identity**

See `netlify.toml`.
