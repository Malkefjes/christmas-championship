import {useLanguage} from '../language';
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

interface GeoPinControllerProps {
  onLoaded?: () => void;
  playerColor: string;
  playerName: string;
  onLockIn: (lat: number, lng: number) => void;
}

export function GeoPinController({
  onLoaded,
  playerColor,
  onLockIn,
}: GeoPinControllerProps) {
  const {tr}=useLanguage();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      zoomControl: false,
      worldCopyJump: true,
      minZoom: 1,
      maxZoom: 18,
    }).setView([30, 12], 2);
    L.control.zoom({zoomInTitle:tr("Zoom in"),zoomOutTitle:tr("Zoom out")}).addTo(map);

    const primaryLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 18,
        attribution: tr("Tiles &copy; Esri"),
      }
    );

    let switchedToFallback = false;
    primaryLayer.on('tileerror', () => {
      if (switchedToFallback) return;
      switchedToFallback = true;
      map.removeLayer(primaryLayer);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; OpenStreetMap',
      }).once('load', () => onLoaded?.()).addTo(map);
    });
    primaryLayer.once('load', () => { if (!switchedToFallback) onLoaded?.(); });
    primaryLayer.addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const lat = Math.round(e.latlng.lat * 10000) / 10000;
      const lng = Math.round(e.latlng.wrap().lng * 10000) / 10000;
      setCoords({ lat, lng });

      const icon = L.divIcon({
        className: 'phone-pin-marker',
        html: `<div style="
          width:18px;height:18px;border-radius:999px;
          background:${playerColor};border:3px solid #06110e;
          box-shadow:0 0 18px ${playerColor};
          transform:translate(-50%,-50%);
        "></div>`,
        iconSize: [0, 0],
      });

      if (markerRef.current) {
        markerRef.current.setLatLng([lat, lng]);
      } else {
        markerRef.current = L.marker([lat, lng], { icon }).addTo(map);
      }
    });

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(el);

    const t1 = setTimeout(() => map.invalidateSize(), 120);
    const t2 = setTimeout(() => map.invalidateSize(), 480);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ro.disconnect();
      markerRef.current = null;
      map.remove();
    };
  }, [playerColor]);

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="text-center text-xs font-semibold text-[#f0c46c]">
        {tr("Zoom in and tap the landmark")}
      </div>

      <div
        ref={containerRef}
        style={{ height: 'min(48vh, 430px)', minHeight: '220px', width: '100%' }}
        className="relative overflow-hidden rounded-2xl border-2 border-[#f0c46c]/35 shadow-xl"
      />

      <button
        disabled={!coords}
        onClick={() => coords && onLockIn(coords.lat, coords.lng)}
        className="gold-glow w-full rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {coords ? tr("LOCK IN PIN") : tr("Tap Map to Drop Pin")}
      </button>
    </div>
  );
}
