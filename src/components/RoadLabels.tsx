import { useEffect, useMemo } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { collectNamedRoadLines, orientLineForLabel } from '../lib/roadLabelPlacement';

const LABEL_MIN_ZOOM = 11;
const PANE = 'roadLabels';

type Props = {
  roadsFC: GeoJSON.FeatureCollection;
  enabled: boolean;
};

/**
 * Road names drawn with SVG textPath so lettering flows along the centerline.
 */
export function RoadLabels({ roadsFC, enabled }: Props) {
  const map = useMap();
  const lines = useMemo(() => collectNamedRoadLines(roadsFC), [roadsFC]);

  useEffect(() => {
    if (!enabled || !lines.length) return;

    let pane = map.getPane(PANE);
    if (!pane) {
      pane = map.createPane(PANE);
      pane.style.zIndex = '650';
      pane.style.pointerEvents = 'none';
    }

    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'road-flow-svg');
    svg.style.position = 'absolute';
    svg.style.left = '0';
    svg.style.top = '0';
    svg.style.pointerEvents = 'none';
    pane.appendChild(svg);

    const defs = document.createElementNS(ns, 'defs');
    const layer = document.createElementNS(ns, 'g');
    svg.appendChild(defs);
    svg.appendChild(layer);

    const redraw = () => {
      const size = map.getSize();
      const topLeft = map.containerPointToLayerPoint([0, 0]);
      svg.setAttribute('width', String(size.x));
      svg.setAttribute('height', String(size.y));
      svg.style.transform = `translate(${topLeft.x}px, ${topLeft.y}px)`;

      while (defs.firstChild) defs.removeChild(defs.firstChild);
      while (layer.firstChild) layer.removeChild(layer.firstChild);

      if (map.getZoom() < LABEL_MIN_ZOOM) return;

      for (const line of lines) {
        const oriented = orientLineForLabel(line.coords);
        const dParts: string[] = [];
        for (let i = 0; i < oriented.length; i++) {
          const [e, n] = oriented[i];
          const p = map.latLngToLayerPoint(L.latLng(n, e));
          const x = p.x - topLeft.x;
          const y = p.y - topLeft.y;
          dParts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`);
        }
        if (dParts.length < 2) continue;

        const pathId = `flow-${line.id}`;
        const path = document.createElementNS(ns, 'path');
        path.setAttribute('id', pathId);
        path.setAttribute('d', dParts.join(' '));
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', 'none');
        defs.appendChild(path);

        // Repeat name along long roads
        const repeats = line.coords.length > 40 ? [22, 50, 78] : [50];
        const sizeClass = line.small
          ? 'road-flow-label road-flow-label--small'
          : line.hierarchy === 'Collector Road'
            ? 'road-flow-label road-flow-label--mid'
            : 'road-flow-label road-flow-label--major';

        repeats.forEach((offset, idx) => {
          const text = document.createElementNS(ns, 'text');
          text.setAttribute('class', sizeClass);

          const textPath = document.createElementNS(ns, 'textPath');
          textPath.setAttribute('href', `#${pathId}`);
          textPath.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', `#${pathId}`);
          textPath.setAttribute('startOffset', `${offset}%`);
          textPath.setAttribute('text-anchor', 'middle');
          textPath.textContent = line.name;

          text.appendChild(textPath);
          text.setAttribute('data-idx', String(idx));
          layer.appendChild(text);
        });
      }
    };

    redraw();
    map.on('moveend zoomend viewreset zoom resize', redraw);
    const t = window.setTimeout(redraw, 50);

    return () => {
      window.clearTimeout(t);
      map.off('moveend zoomend viewreset zoom resize', redraw);
      svg.remove();
    };
  }, [map, lines, enabled]);

  return null;
}
