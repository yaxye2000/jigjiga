# Jigjiga Address Intelligence

Leadership briefing map for **Jigjiga** (Somali Region): Adindan imagery + searchable **Dudahiddi** matched parcels. Built for **Netlify** static hosting.

## What leaders see

- **Imagery:** five neighborhoods (Dudahiddi, Qoordheere, Laaca, Garabcase, Kaaraamardha) as a mosaic / tile grid in **EPSG:20138**
- **Registry parcels:** Dudahiddi pilot only (`MATCHED` status from source data — not simulated verification)
- **District jumps**, honest coverage banner, CSV / GeoJSON export for the planning office
- **Briefing access gate** before owner/phone PII (session code; prefer Netlify password / Identity in production)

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

Briefing code (session): `jigjiga-brief`

Optional ortho XYZ (GDAL or `sharp`):

```bash
npm i -D sharp
npm run tiles
```

## Build / Netlify

```bash
npm run build
```

- Build command: `npm run build`
- Publish directory: `dist`
- Site: `jigjiga-addressing` (do not overwrite other Netlify sites)
- Prefer GitHub → Netlify auto-deploy when credits allow
- Protect PII: Netlify **Password Protection** or **Identity** in addition to the in-app briefing gate

See `netlify.toml`.
