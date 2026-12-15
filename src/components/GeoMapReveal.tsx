import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { PlayerRevealResult } from '../../shared/types';

interface GeoMapRevealProps {
  targetLat: number;
  targetLng: number;
  targetTitle: string;
  targetCountry: string;
  results: PlayerRevealResult[];
}

export function GeoMapReveal({
  targetLat,
  targetLng,
  targetTitle,
  targetCountry,
  results,
}: GeoMapRevealProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
    }).setView([targetLat, targetLng], 4);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      subdomains: 'abcd',
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap &copy; CARTO',
    }).addTo(map);

    const boundsPoints: L.LatLngExpression[] = [[targetLat, targetLng]];

    // Draw player pins & geodesic dashed lines
    for (const r of results) {
      if (r.lat === undefined || r.lng === undefined) continue;
      boundsPoints.push([r.lat, r.lng]);

      L.polyline(
        [
          [r.lat, r.lng],
          [targetLat, targetLng],
        ],
        {
          color: r.color || '#f0c46c',
          weight: 3,
          opacity: 0.85,
          dashArray: '8 8',
        }
      ).addTo(map);

      const icon = L.divIcon({
        className: 'custom-player-pin',
        html: `<div style="
          display:flex;align-items:center;gap:5px;
          background:#071712;border:2px solid ${r.color || '#f0c46c'};
          color:#f7f4ec;padding:3px 8px;border-radius:999px;
          font-weight:700;font-size:12px;white-space:nowrap;
          box-shadow:0 6px 18px rgba(0,0,0,0.55);
          transform:translate(-50%,-50%);
        "><span>${r.avatar}</span><span>${escapeHtml(r.name)}</span></div>`,
        iconSize: [0, 0],
      });

      L.marker([r.lat, r.lng], { icon }).addTo(map);
    }

    // Target glowing gold star marker on top
    const targetIcon = L.divIcon({
      className: 'custom-target-pin',
      html: `<div style="
        display:flex;flex-direction:column;align-items:center;
        transform:translate(-50%,-100%);
      ">
        <div style="
          background:linear-gradient(135deg,#fff0c2,#e5b24c);
          color:#06110e;font-weight:800;font-size:13px;
          padding:5px 12px;border-radius:999px;white-space:nowrap;
          box-shadow:0 0 24px rgba(240,196,108,0.8),0 6px 18px rgba(0,0,0,0.6);
          border:2px solid #06110e;
        ">★ ${escapeHtml(targetTitle)}, ${escapeHtml(targetCountry)}</div>
        <div style="
          width:14px;height:14px;border-radius:999px;margin-top:4px;
          background:#f0c46c;border:3px solid #06110e;
          box-shadow:0 0 18px #f0c46c;
        "></div>
      </div>`,
      iconSize: [0, 0],
    });
    L.marker([targetLat, targetLng], { icon: targetIcon, zIndexOffset: 1000 }).addTo(map);

    if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [55, 55], maxZoom: 6 });
    } else {
      map.setView([targetLat, targetLng], 5);
    }

    // Ensure proper layout inside flex container
    const resizeTimer = setTimeout(() => map.invalidateSize(), 150);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
    };
  }, [targetLat, targetLng, targetTitle, targetCountry, results]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full overflow-hidden rounded-2xl border border-[#f0c46c]/30 shadow-2xl"
    />
  );
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
