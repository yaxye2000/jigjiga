# Jigjiga Address Intelligence

React + Leaflet map for **Jigjiga** roads and parcels. Built for **Netlify** deploy.

## Data (unchanged colours & CRS)

| File | Role | Symbology |
|------|------|-----------|
| `public/centerline.geojson.gz` | Road centerlines | `Road_Hiera` → official CIVIS road colours |
| `public/detail_plan.geojson.gz` | Parcel / plot polygons | `General_La` → official zone colours |
| `public/landuse.geojson.gz` | Land-use zoning | same zone palette |

Coordinates stay in **Adindan / UTM 38N (EPSG:20138)**. The map uses a native Adindan metre CRS — **layers are not reprojected to WGS84**.

## Local

```bash
npm install
npm run dev
```

## Build / Netlify

```bash
npm run build
```

- Build command: `npm run build`
- Publish directory: `dist`
- See `netlify.toml`
