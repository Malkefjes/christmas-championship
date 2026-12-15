import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { MapPin } from 'lucide-react';

interface GeoPinControllerProps {
  playerColor: string;
  playerAvatar: string;
  onLockIn: (lat: number, lng: number) => void;
}

export function GeoPinController({
  playerColor,
  playerAvatar,
  onLockIn,
}: GeoPinControllerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const map = L.map(el, {
      zoomControl: true,
      worldCopyJump: true,
    }).setView([32, 12], 2);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      subdomains: 'abcd',
      maxZoom: 18,
      attribution: '&copy; OSM &copy; CARTO',
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const lat = Math.round(e.latlng.lat * 10000) / 10000;
      const lng = Math.round(e.latlng.lng * 10000) / 10000;
      setCoords({ lat, lng });

      const icon = L.divIcon({
        className: 'phone-pin-marker',
        html: `<div style="
          display:flex;align-items:center;justify-content:center;
          width:36px;height:36px;border-radius:999px;
          background:#071712;border:3px solid ${playerColor};
          font-size:18px;box-shadow:0 0 20px ${playerColor};
          transform:translate(-50%,-50%);
        ">${playerAvatar}</div>`,
        iconSize: [0, 0],
      });

      if (markerRef.current) {
        markerRef.current.setLatLng([lat, lng]);
      } else {
        markerRef.current = L.marker([lat, lng], { icon }).addTo(map);
      }
    });

    const resizeTimer = setTimeout(() => map.invalidateSize(), 150);

    return () => {
      clearTimeout(resizeTimer);
      markerRef.current = null;
      map.remove();
    };
  }, [playerAvatar, playerColor]);

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="text-center text-xs font-semibold text-[#f0c46c]">
        Pinch to zoom · Tap anywhere on Earth to drop your pin
      </div>

      <div
        ref={containerRef}
        className="min-h-[310px] flex-1 overflow-hidden rounded-2xl border-2 border-[#f0c46c]/35 shadow-xl"
      />

      <button
        disabled={!coords}
        onClick={() => coords && onLockIn(coords.lat, coords.lng)}
        className="gold-glow flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#f5d27e] to-[#d99b38] py-4 text-lg font-extrabold text-[#06110e] transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <MapPin className="h-5 w-5" />
        {coords ? 'LOCK IN PIN' : 'Tap Map to Drop Pin'}
      </button>
    </div>
  );
}
