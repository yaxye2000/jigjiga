import type { LoadProgress } from '../hooks/useGisData';

type Props = {
  progress: LoadProgress;
  error?: string | null;
};

export function BootScreen({ progress, error }: Props) {
  return (
    <div className="boot">
      <div className="boot-card">
        <div className="boot-brand">JIGJIGA</div>
        <h1>{error ? 'Could not open the map' : 'Opening your map'}</h1>
        <p>{error || progress.label}</p>
        <div className="boot-bar">
          <i style={{ width: `${Math.max(4, progress.pct)}%`, background: error ? '#ce4356' : undefined }} />
        </div>
        {error ? (
          <p className="boot-hint">
            Check your connection, then refresh. Locally run <code>npm run dev</code>. On Netlify,
            confirm <code>centerline</code>, <code>dudahid_matched</code>, and <code>blocks</code>{' '}
            <code>*.geojson.gz</code> files are published.
          </p>
        ) : (
          <p className="boot-hint">Map appears as soon as parcels download — search finishes right after.</p>
        )}
      </div>
    </div>
  );
}
