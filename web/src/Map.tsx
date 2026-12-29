import L from 'leaflet';
import { useEffect, useRef } from 'react';

export type MapPin = { id: string; name: string; lat: number; lng: number; radius: number };

/** OpenStreetMap. With `onPick`, a click or a dragged pin gives the new place. */
export default function MapView({ pins, onPick, onSelect, label }: { pins: MapPin[]; onPick?: (lat: number, lng: number) => void; onSelect?: (id: string) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>(null);
  const layer = useRef<L.LayerGroup>(null);
  const handlers = useRef({ onPick, onSelect });
  handlers.current = { onPick, onSelect };
  const canPick = Boolean(onPick);

  useEffect(() => {
    const m = L.map(box.current!, { scrollWheelZoom: true }).setView([31.8, 35], 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    m.on('click', (e) => { const p = e.latlng.wrap(); handlers.current.onPick?.(p.lat, p.lng); });
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    const watch = new ResizeObserver(() => m.invalidateSize());
    watch.observe(box.current!);
    return () => { watch.disconnect(); m.remove(); };
  }, []);

  const key = pins.map((p) => `${p.id}|${p.name}|${p.lat}|${p.lng}|${p.radius}`).join();
  const fitted = useRef('');
  useEffect(() => {
    const group = layer.current!;
    group.clearLayers();
    for (const p of pins) {
      L.circle([p.lat, p.lng], { radius: p.radius, color: '#1F8A7E', weight: 1.5, fillOpacity: 0.14, interactive: false }).addTo(group);
      const marker = L.marker([p.lat, p.lng], {
        icon: L.divIcon({ className: 'map-pin', iconSize: [22, 22] }),
        title: p.name,
        alt: p.name,
        draggable: canPick,
        keyboard: Boolean(onSelect),
      }).addTo(group);
      // A text node, so a gate's name can never become page markup.
      if (onSelect) {
        marker.bindTooltip(document.createTextNode(p.name) as unknown as HTMLElement, { direction: 'top', offset: [0, -10], permanent: pins.length <= 6 });
        marker.on('click', () => handlers.current.onSelect?.(p.id));
      }
      marker.on('dragend', () => { const at = marker.getLatLng().wrap(); handlers.current.onPick?.(at.lat, at.lng); });
    }
    // Fit once per set of gates. Moving one pin must not move the map away.
    const ids = pins.map((p) => p.id).join();
    if (pins.length && fitted.current !== ids) {
      fitted.current = ids;
      map.current!.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lng])), { maxZoom: 17, padding: [60, 60], animate: false });
    }
    // `key` stands for the pins.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, canPick]);

  return <div ref={box} className="map" dir="ltr" role="region" aria-label={label} />;
}
