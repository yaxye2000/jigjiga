import { useEffect, useState } from 'react';
import { withAdindanCrsProperty } from '../lib/adindan';
import {
  buildAddressesAsync,
  buildRoads,
  type AddressRecord,
  type RoadRecord,
} from '../lib/addressModel';
import {
  applyDudahiddiRoadNames,
  buildNamedRoadAddresses,
  type RoadAddress,
} from '../lib/dudahiddiRoadNames';
import { GIS_FILES, loadGzipGeoJSON } from '../lib/loadGeoJson';
import { normalizeMatchedParcels } from '../lib/matchedParcels';

export type GisBundle = {
  roadsFC: GeoJSON.FeatureCollection;
  landuseFC: GeoJSON.FeatureCollection;
  parcelsFC: GeoJSON.FeatureCollection;
  /** Real matched Dudahid parcels — map + search. */
  digitizedFC: GeoJSON.FeatureCollection;
  /** Road-network urban blocks (faces). */
  blocksFC: GeoJSON.FeatureCollection;
  roads: RoadRecord[];
  namedRoads: RoadAddress[];
  addresses: AddressRecord[];
  digitizedAddresses: AddressRecord[];
  /** False while search index is still building in the background. */
  searchReady: boolean;
};

export type LoadProgress = { pct: number; label: string };

export function useGisData() {
  const [data, setData] = useState<GisBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<LoadProgress>({
    pct: 4,
    label: 'Starting…',
  });

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        setProgress({ pct: 12, label: 'Downloading roads, parcels & blocks…' });

        // Only the files that ship with the app — fetch them together.
        // landuse / detail_plan are optional overlays and are not in public/ today.
        const [roadsRaw, matchedRaw, blocksRaw] = await Promise.all([
          loadGzipGeoJSON(GIS_FILES.centerline),
          loadGzipGeoJSON(GIS_FILES.dudahid_matched),
          loadGzipGeoJSON(GIS_FILES.blocks),
        ]);
        if (cancelled) return;

        setProgress({ pct: 55, label: 'Preparing map…' });
        await new Promise<void>((r) => setTimeout(r, 0));

        const roadsFC = withAdindanCrsProperty(applyDudahiddiRoadNames(roadsRaw));
        const landuseFC: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: [],
        };
        const parcelsFC: GeoJSON.FeatureCollection = {
          type: 'FeatureCollection',
          features: [],
        };
        const digitizedFC = withAdindanCrsProperty(normalizeMatchedParcels(matchedRaw));
        const blocksFC = withAdindanCrsProperty(blocksRaw);
        const roads = buildRoads(roadsFC);
        const namedRoads = buildNamedRoadAddresses(roads);
        if (cancelled) return;

        // Show the map immediately — search index fills in right after.
        setData({
          roadsFC,
          landuseFC,
          parcelsFC,
          digitizedFC,
          blocksFC,
          roads,
          namedRoads,
          addresses: [],
          digitizedAddresses: [],
          searchReady: false,
        });
        setProgress({ pct: 72, label: 'Indexing parcels for search…' });

        const digitizedAddresses = await buildAddressesAsync(
          digitizedFC,
          roads,
          blocksFC,
          {
            batchSize: 300,
            onProgress: (done, total) => {
              if (cancelled || !total) return;
              const pct = 72 + Math.round((done / total) * 26);
              setProgress({
                pct,
                label: `Indexing parcels… ${done.toLocaleString()} / ${total.toLocaleString()}`,
              });
            },
          },
        );
        if (cancelled) return;

        setProgress({ pct: 100, label: 'Ready' });
        setData((prev) =>
          prev
            ? {
                ...prev,
                addresses: digitizedAddresses,
                digitizedAddresses,
                searchReady: true,
              }
            : {
                roadsFC,
                landuseFC,
                parcelsFC,
                digitizedFC,
                blocksFC,
                roads,
                namedRoads,
                addresses: digitizedAddresses,
                digitizedAddresses,
                searchReady: true,
              },
        );
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Failed to load GIS data');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return { data, error, progress };
}
