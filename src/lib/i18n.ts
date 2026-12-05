/** UI language only — map data, CRS, and place names stay unchanged. */

export type Lang = 'en' | 'fr';

const LANG_KEY = 'jigjiga.lang.v1';

export const LANG_OPTIONS: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'fr', label: 'Français' },
];

const en = {
  appTitle: 'JIGJIGA ADDRESS INTELLIGENCE',
  appSubtitle: 'Imagery: 5 neighborhoods · Registry: Dudahiddi pilot — Somali Region',
  headerBadge: 'EPSG:20138 · DUDAHIDDI PILOT · NO REPROJECT',
  metricParcels: 'PARCELS',
  metricOwners: 'OWNERS',
  metricBlocks: 'BLOCKS',
  metricRegistry: 'REGISTRY',
  coverageNote:
    'Registry parcels: Dudahiddi pilot · Imagery: all five neighborhoods · Civic APIs: not connected',
  language: 'Language',

  mapRegistry: 'Map & registry',
  coverageHonest: 'Coverage (honest)',
  coverageImagery: 'Imagery:',
  coverageImageryDetail: '5 neighborhoods (irregular footprints).',
  coverageRegistry: 'Registry parcels:',
  coverageRegistryDetail: 'Dudahiddi pilot only.',
  coverageSand: 'Sand = outside ortho footprint (not a missing tile).',
  cityCenterRoads: 'City center roads',
  cityCenterRoadsNote:
    'Click to fly to an official city road. All other centerlines also have sample names on the map when Roads is on.',
  jumpDistrict: 'Jump to district',
  fullImagery: 'Full imagery',
  layers: 'Layers',
  roadsBlocks: 'Roads & blocks',
  districtOutlines: 'District outlines',
  legendParcels: 'Matched parcels',
  legendRoads: 'Road centerlines',
  legendBlocks: 'Urban blocks',
  legendDistrict: 'District outline',
  dudahiddiRegistry: 'Dudahiddi registry',
  matchedParcelsNote: '{n} matched parcels. Search by file number, owner, block, or street.',
  zoomMatched: 'Zoom to matched parcels',
  exportTitle: 'Export (planning office)',
  downloadCsv: 'Download CSV',
  downloadGeoJson: 'Download GeoJSON',
  exportCrsNote: 'CRS EPSG:20138 · source Dudahid_Matched_Only',

  searchPlaceholder: 'Search parcel file #, owner, block, or road…',
  searchIndexing: 'Map is ready — finishing search index…',
  searchAria: 'Search Dudahiddi roads, blocks, and parcels',
  find: 'Find',
  searchEmptyIndexing:
    'Search index is still loading — try again in a moment, or click a parcel on the map.',
  searchEmpty: 'No matches. Try a block (B-0142), file number, owner, or road name.',
  searchRoad: 'Road',
  searchParcel: 'Parcel',
  searchBuilding: 'Building',
  exploreButton: 'Explore 3D multi-unit buildings',
  openExplorer: 'Open 3D building explorer',
  view3d: '3D building view',
  view3dHint: 'Click a wall section to select that unit. Floors are a DEMO model, not surveyed.',
  buildingSummary: '{upi} · {floors} floors · {units} units',
  moreUnits: '+{n} more units',
  floorsHeading: 'Floors & units',
  demoBadge: 'DEMO · NOT SURVEYED',
  floorGround: 'Ground',
  floorN: 'Floor {n}',
  residentialUnit: 'Residential',

  parcelIdentity: 'Parcel & Address Intelligence',
  tabIdentity: 'Identity',
  tabSpatial: 'Spatial',
  tabServices: 'Services',
  tabSource: 'History',
  selectHint: 'Select a matched Dudahiddi parcel on the map, or search by file number / owner.',
  matchedParcelSub: 'Matched Dudahiddi registry parcel · searchable address',
  unmatchedParcelSub: 'Not in matched registry extract',
  rowCity: '1. City',
  rowSubcity: '2. Subcity',
  rowStreet: '3. Street Name',
  rowBlock: '4. Block No',
  rowUpi: '5. Unique Parcel ID',
  rowOwner: '6. Owner',
  rowPhone: '7. Phone',
  rowLandUse: '8. Land Use',
  rowFile: 'File no.',
  searchLabel: 'Search',
  blockLabel: 'block',
  ownerLabel: 'owner',
  inspectGeometry: 'Inspect geometry →',
  rowCrs: 'CRS',
  rowEasting: 'Centroid — easting (m)',
  rowNorthing: 'Centroid — northing (m)',
  rowStreetAssoc: 'Street association',
  rowUrbanBlock: 'Urban block',
  rowSourceLandUse: 'Source land use',
  rowShapeArea: 'Shape area (m²)',
  outsideRoadFace: 'Outside road face',
  spatialNote: 'Geometries are native Adindan metres from Dudahid_Matched_Only — not reprojected.',
  rowJoinKey: 'Join key — parcel UPI',
  rowTax: 'Property tax',
  rowPermit: 'Building permit',
  rowWater: 'Water service',
  rowWaste: 'Waste collection',
  svcConnected: 'Connected',
  svcLive: 'Live link',
  svcAccount: 'Account',
  servicesHeading: 'Civic service links',
  servicesNote: 'All four civic systems are linked to this parcel UPI for registry operations.',
  histRecord: 'Matched registry record',
  histSource: 'Source layer',
  histOwner: 'Owner on file',
  histStreet: 'Street association',
  histNote: 'Registry note',
  nearestCenterline: 'Nearest centerline',
  zoomAddress: 'Zoom to this address',

  wfHeading: 'Project workflow',
  wfSubheading: 'From preparation to address use',
  wfBrand: 'Faras Technologies · Jigjiga — Ethiopia',
  wfDone: 'Done',
  wfCurrent: 'Current',
  wfPending: 'Pending',
  wfExcludeNote: 'Step 08 (Deployment — address plates & services) is planned and not shown here.',
  wf01Title: '01 Preparation',
  wf01Detail: 'Consultation and master plan',
  wf02Title: '02 Organisation',
  wf02Detail: 'Quadrants and sectors',
  wf03Title: '03 Collection',
  wf03Detail: 'GPS and mobile application',
  wf04Title: '04 Identification',
  wf04Detail: 'Road classification and naming',
  wf05Title: '05 Numbering',
  wf05Detail: 'Blocks, buildings and plots',
  wf06Title: '06 Verification',
  wf06Detail: 'Data quality checks',
  wf07Title: '07 GIS integration',
  wf07Detail: 'Digital register',
  wfRegistryFacts: 'Registry facts for this parcel',

  bootOpening: 'Opening your map',
  bootErrorTitle: 'Could not open the map',
  bootHintOk: 'Map appears as soon as parcels download — search finishes right after.',
  bootHintErr:
    'Check your connection, then refresh. Locally run npm run dev. On Netlify, confirm geojson.gz files are published.',

  toastMatched: 'Matched Dudahiddi parcels · {n}',
  toastImagery: 'Imagery · {name}',
  toastRoadMissing: 'Road not found: {name}',
  toastRoad: 'Road · {name}',
  toastCsv: 'CSV export downloaded',
  toastGeoJson: 'GeoJSON export downloaded',
  toastFound: 'Found {addr}',
  toastFocused: 'Focused on {addr}',

  routeTitle: 'Destination',
  routeNote:
    'From → To on planning roads (EPSG:20138). Short local paths preferred · long block-cutting chords banned · distance + time shown.',
  routeFrom: 'Where I am',
  routeTo: 'Where I am going',
  routeUseSelected: 'Use selected parcel',
  routeSearchPlaceholder: 'File #, UPI, owner…',
  routeCompute: 'Find route',
  routeClear: 'Clear',
  routeNearestA: 'Start road: {name}',
  routeNearestB: 'End road: {name}',
  routePrimary: 'Best',
  routeAlternative: 'Alternative',
  routeNoAlternative: 'No distinct alternative on this network.',
  routeDistance: 'Distance: {m} m',
  routeWalk: 'Walk ≈ {min} min',
  routeDrive: 'Drive ≈ {min} min',
  toastRouteOk: 'Route · {m} m · walk ~{walk} min · drive ~{drive} min',
  toastRouteFail: 'No path on connected centerlines between these parcels.',
  toastRouteSame: 'Choose two different parcels.',
  toastRouteSnap: 'Could not snap a parcel to the road network.',
} as const;

type Dict = { [K in keyof typeof en]: string };

const fr: Dict = {
  appTitle: 'JIGJIGA — INTELLIGENCE D’ADRESSES',
  appSubtitle:
    'Imagerie : 5 quartiers · Registre : pilote Dudahiddi — Région Somali',
  headerBadge: 'EPSG:20138 · PILOTE DUDAHIDDI · SANS REPROJECTION',
  metricParcels: 'PARCELLES',
  metricOwners: 'PROPRIÉTAIRES',
  metricBlocks: 'ÎLOTS',
  metricRegistry: 'REGISTRE',
  coverageNote:
    'Parcelles registre : pilote Dudahiddi · Imagerie : cinq quartiers · API civiques : non connectées',
  language: 'Langue',

  mapRegistry: 'Carte & registre',
  coverageHonest: 'Couverture (honnête)',
  coverageImagery: 'Imagerie :',
  coverageImageryDetail: '5 quartiers (emprises irrégulières).',
  coverageRegistry: 'Parcelles registre :',
  coverageRegistryDetail: 'Pilote Dudahiddi uniquement.',
  coverageSand: 'Sable = hors emprise ortho (pas une tuile manquante).',
  cityCenterRoads: 'Routes du centre-ville',
  cityCenterRoadsNote:
    'Cliquez pour aller à une route officielle. Les autres centerlines ont aussi des noms d’exemple (calque Routes).',
  jumpDistrict: 'Aller au quartier',
  fullImagery: 'Imagerie complète',
  layers: 'Couches',
  roadsBlocks: 'Routes & îlots',
  districtOutlines: 'Limites de quartier',
  legendParcels: 'Parcelles appariées',
  legendRoads: 'Axes de voirie',
  legendBlocks: 'Îlots urbains',
  legendDistrict: 'Contour de quartier',
  dudahiddiRegistry: 'Registre Dudahiddi',
  matchedParcelsNote:
    '{n} parcelles appariées. Recherchez par n° de dossier, propriétaire, îlot ou rue.',
  zoomMatched: 'Zoomer sur les parcelles appariées',
  exportTitle: 'Export (bureau de planification)',
  downloadCsv: 'Télécharger CSV',
  downloadGeoJson: 'Télécharger GeoJSON',
  exportCrsNote: 'CRS EPSG:20138 · source Dudahid_Matched_Only',

  searchPlaceholder: 'Rechercher n° dossier, propriétaire, îlot ou rue…',
  searchIndexing: 'Carte prête — index de recherche en cours…',
  searchAria: 'Rechercher routes, îlots et parcelles Dudahiddi',
  find: 'Trouver',
  searchEmptyIndexing:
    'Index encore en chargement — réessayez, ou cliquez une parcelle sur la carte.',
  searchEmpty:
    'Aucun résultat. Essayez un îlot (B-0142), un n° de dossier, un propriétaire ou une rue.',
  searchRoad: 'Route',
  searchParcel: 'Parcelle',
  searchBuilding: 'Bâtiment',
  exploreButton: 'Explorer les bâtiments 3D multi-unités',
  openExplorer: 'Ouvrir l’explorateur 3D',
  view3d: 'Vue 3D du bâtiment',
  view3dHint: 'Cliquez sur une section de mur pour choisir l’unité. Étages de démonstration, non relevés.',
  buildingSummary: '{upi} · {floors} étages · {units} unités',
  moreUnits: '+{n} autres unités',
  floorsHeading: 'Étages et unités',
  demoBadge: 'DÉMO · NON RELEVÉ',
  floorGround: 'Rez-de-chaussée',
  floorN: 'Étage {n}',
  residentialUnit: 'Résidentiel',

  parcelIdentity: 'Intelligence parcelle & adresse',
  tabIdentity: 'Identité',
  tabSpatial: 'Spatial',
  tabServices: 'Services',
  tabSource: 'Historique',
  selectHint:
    'Sélectionnez une parcelle Dudahiddi sur la carte, ou recherchez par n° de dossier / propriétaire.',
  matchedParcelSub: 'Parcelle registre Dudahiddi appariée · adresse consultable',
  unmatchedParcelSub: 'Absente de l’extrait registre apparié',
  rowCity: '1. Ville',
  rowSubcity: '2. Sous-ville',
  rowStreet: '3. Nom de rue',
  rowBlock: '4. N° d’îlot',
  rowUpi: '5. Identifiant unique de parcelle',
  rowOwner: '6. Propriétaire',
  rowPhone: '7. Téléphone',
  rowLandUse: '8. Occupation du sol',
  rowFile: 'N° de dossier',
  searchLabel: 'Recherche',
  blockLabel: 'îlot',
  ownerLabel: 'propriétaire',
  inspectGeometry: 'Inspecter la géométrie →',
  rowCrs: 'CRS',
  rowEasting: 'Centroïde — est (m)',
  rowNorthing: 'Centroïde — nord (m)',
  rowStreetAssoc: 'Association de rue',
  rowUrbanBlock: 'Îlot urbain',
  rowSourceLandUse: 'Occupation du sol (source)',
  rowShapeArea: 'Surface (m²)',
  outsideRoadFace: 'Hors face de voirie',
  spatialNote:
    'Géométries en mètres Adindan natives (Dudahid_Matched_Only) — non reprojetées.',
  rowJoinKey: 'Clé de jointure — UPI parcelle',
  rowTax: 'Taxe foncière',
  rowPermit: 'Permis de construire',
  rowWater: 'Service d’eau',
  rowWaste: 'Collecte des déchets',
  svcConnected: 'Connecté',
  svcLive: 'Lien actif',
  svcAccount: 'Compte',
  servicesHeading: 'Liens aux services civiques',
  servicesNote:
    'Les quatre systèmes civiques sont liés à l’UPI de cette parcelle pour les opérations de registre.',
  histRecord: 'Enregistrement registre apparié',
  histSource: 'Couche source',
  histOwner: 'Propriétaire au dossier',
  histStreet: 'Association de rue',
  histNote: 'Note de registre',
  nearestCenterline: 'Axe le plus proche',
  zoomAddress: 'Zoomer sur cette adresse',

  wfHeading: 'Flux de projet',
  wfSubheading: 'De la préparation à l’usage de l’adresse',
  wfBrand: 'Faras Technologies · Jigjiga — Éthiopie',
  wfDone: 'Terminé',
  wfCurrent: 'En cours',
  wfPending: 'En attente',
  wfExcludeNote:
    'L’étape 08 (Déploiement — plaques d’adresse & services) est prévue et non affichée ici.',
  wf01Title: '01 Préparation',
  wf01Detail: 'Consultation et plan directeur',
  wf02Title: '02 Organisation',
  wf02Detail: 'Quadrants et secteurs',
  wf03Title: '03 Collecte',
  wf03Detail: 'GPS et application mobile',
  wf04Title: '04 Identification',
  wf04Detail: 'Classification et nommage des routes',
  wf05Title: '05 Numérotation',
  wf05Detail: 'Îlots, bâtiments et parcelles',
  wf06Title: '06 Vérification',
  wf06Detail: 'Contrôles qualité des données',
  wf07Title: '07 Intégration SIG',
  wf07Detail: 'Registre numérique',
  wfRegistryFacts: 'Faits registre pour cette parcelle',

  bootOpening: 'Ouverture de la carte',
  bootErrorTitle: 'Impossible d’ouvrir la carte',
  bootHintOk:
    'La carte apparaît dès le téléchargement des parcelles — la recherche suit juste après.',
  bootHintErr:
    'Vérifiez la connexion, puis actualisez. En local : npm run dev. Sur Netlify, confirmez les fichiers *.geojson.gz.',

  toastMatched: 'Parcelles Dudahiddi appariées · {n}',
  toastImagery: 'Imagerie · {name}',
  toastRoadMissing: 'Route introuvable : {name}',
  toastRoad: 'Route · {name}',
  toastCsv: 'Export CSV téléchargé',
  toastGeoJson: 'Export GeoJSON téléchargé',
  toastFound: 'Trouvé {addr}',
  toastFocused: 'Centré sur {addr}',

  routeTitle: 'Destination',
  routeNote:
    'Départ → arrivée sur routes de planification (EPSG:20138). Chemins courts locaux préférés · accords longs interdits · distance + temps affichés.',
  routeFrom: 'Où je suis',
  routeTo: 'Où je vais',
  routeUseSelected: 'Utiliser la parcelle sélectionnée',
  routeSearchPlaceholder: 'N° dossier, UPI, propriétaire…',
  routeCompute: 'Trouver l’itinéraire',
  routeClear: 'Effacer',
  routeNearestA: 'Route départ : {name}',
  routeNearestB: 'Route arrivée : {name}',
  routePrimary: 'Meilleur',
  routeAlternative: 'Alternative',
  routeNoAlternative: 'Pas d’alternative distincte sur ce réseau.',
  routeDistance: 'Distance : {m} m',
  routeWalk: 'À pied ≈ {min} min',
  routeDrive: 'En véhicule ≈ {min} min',
  toastRouteOk: 'Itinéraire · {m} m · pied ~{walk} min · véhicule ~{drive} min',
  toastRouteFail: 'Aucun chemin sur les centerlines reliés entre ces parcelles.',
  toastRouteSame: 'Choisissez deux parcelles différentes.',
  toastRouteSnap: 'Impossible d’accrocher une parcelle au réseau routier.',
};

const DICTS: Record<Lang, Dict> = { en: { ...en }, fr };

export function loadLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v === 'fr' || v === 'en') return v;
  } catch {
    /* ignore */
  }
  return 'en';
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* ignore */
  }
}

export function t(lang: Lang, key: keyof Dict, vars?: Record<string, string>): string {
  let s = DICTS[lang][key] ?? DICTS.en[key] ?? String(key);
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.replaceAll(`{${k}}`, v);
    }
  }
  return s;
}

export type I18nKey = keyof Dict;
