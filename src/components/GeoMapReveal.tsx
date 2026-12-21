import {useLanguage} from '../language';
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
  const {tr}=useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
    }).setView([targetLat, targetLng], 4);

    const primaryLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 18,
        attribution: tr("Tiles &copy; Esri"),
      }
    );

    let switched = false;
    primaryLayer.on('tileerror', () => {
      if (switched) return;
      switched = true;
      map.removeLayer(primaryLayer);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; OpenStreetMap',
      }).addTo(map);
    });
    primaryLayer.addTo(map);

    const boundsPoints: L.LatLngExpression[] = [[targetLat, targetLng]];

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
          opacity: 0.9,
          dashArray: '8 8',
        }
      ).addTo(map);

      const icon = L.divIcon({
        className: r.pinpoint?'custom-player-pin pinpoint-pin':'custom-player-pin',
        html: `<div style="
          display:flex;width:max-content;align-items:center;gap:6px;
          background:#071712;border:2px solid ${r.color || '#f0c46c'};
          color:#f7f4ec;padding:4px 10px;border-radius:999px;
          font-weight:700;font-size:12px;white-space:nowrap;
          box-shadow:0 6px 18px rgba(0,0,0,0.55);
          transform:translate(-50%,-50%);
        "><span style="width:8px;height:8px;border-radius:999px;background:${r.color || '#f0c46c'};display:inline-block;"></span><span>${escapeHtml(r.name)}</span></div>`,
        iconSize: [0, 0],
      });

      L.marker([r.lat, r.lng], { icon, zIndexOffset:r.pinpoint?900:0 }).addTo(map);
    }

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

    const fit = () => {
      map.invalidateSize();
      if (boundsPoints.length > 1) {
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [63, 65], maxZoom: 17 });
      } else {
        map.setView([targetLat, targetLng], 5);
      }
    };

    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);

    fit();
    const t1 = setTimeout(fit, 150);
    const t2 = setTimeout(fit, 480);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ro.disconnect();
      map.remove();
    };
  }, [targetLat, targetLng, targetTitle, targetCountry, results]);

  return (
    <div
      ref={containerRef}
      style={{ height: 'min(440px, 49vh)', width: '100%' }}
      className="relative overflow-hidden rounded-2xl border border-[#f0c46c]/30 shadow-2xl"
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
