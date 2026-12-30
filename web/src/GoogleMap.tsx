import { useEffect, useRef, useState } from 'react';
import { gateMapStyle } from '../../src/ui/mapStyle';
import type { ThemeColors } from '../../src/ui/theme';
import i18n from './i18n';
import type { MapProps } from './Map';

declare global {
  interface Window { gateautoMapReady?: () => void; gm_authFailure?: () => void }
}

let loading: Promise<void> | null = null;
const refused = new Set<() => void>();

/** Loads Google's script once, the first time that a map is shown. */
function load(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    window.gateautoMapReady = resolve;
    // Google calls this when the key is wrong or not allowed on this site.
    window.gm_authFailure = () => refused.forEach((fn) => fn());
    const query = new URLSearchParams({
      key: import.meta.env.VITE_GOOGLE_MAPS_KEY, v: 'quarterly', loading: 'async', callback: 'gateautoMapReady',
      language: i18n.language, region: 'IL',
    });
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?${query}`;
    script.onerror = () => reject(new Error('Google Maps did not load'));
    document.head.append(script);
  });
  return loading;
}

const scheme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
/** The phone app's own map colors. */
const styles = () => gateMapStyle(scheme(), { primary: '#1A4A47' } as ThemeColors) as google.maps.MapTypeStyle[];

export default function GoogleMap({ pins, onPick, onSelect, label, onFail }: MapProps & { onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const handlers = useRef({ onPick, onSelect, onFail });
  handlers.current = { onPick, onSelect, onFail };
  const canPick = Boolean(onPick);
  const canSelect = Boolean(onSelect);

  useEffect(() => {
    let live = true;
    const fail = () => live && handlers.current.onFail();
    refused.add(fail);
    load().then(() => {
      if (!live) return;
      setMap(new google.maps.Map(box.current!, {
        center: { lat: 31.8, lng: 35 }, zoom: 7, styles: styles(), backgroundColor: 'transparent',
        clickableIcons: false, rotateControl: false, fullscreenControl: false, mapTypeControl: true, streetViewControl: true,
        gestureHandling: canSelect ? 'greedy' : 'cooperative',
        mapTypeControlOptions: { mapTypeIds: ['roadmap', 'satellite'] },
      }));
    }, fail);
    return () => { live = false; refused.delete(fail); };
    // The map is made once. The pins and handlers below keep it current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!map) return;
    const click = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (e.latLng) handlers.current.onPick?.(e.latLng.lat(), e.latLng.lng());
    });
    const watch = new MutationObserver(() => map.setOptions({ styles: styles() }));
    watch.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => { click.remove(); watch.disconnect(); };
  }, [map]);

  const key = pins.map((p) => `${p.id}|${p.name}|${p.lat}|${p.lng}|${p.radius}`).join();
  const fitted = useRef('');
  useEffect(() => {
    if (!map) return;
    const shapes = pins.flatMap((p) => {
      const at = { lat: p.lat, lng: p.lng };
      const circle = new google.maps.Circle({ map, center: at, radius: p.radius, strokeColor: '#1F8A7E', strokeWeight: 1.5, fillColor: '#1F8A7E', fillOpacity: 0.14, clickable: false });
      const marker = new google.maps.Marker({
        map, position: at, title: p.name, draggable: canPick, clickable: canSelect || canPick,
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: 9, fillColor: '#1F8A7E', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 },
        label: canSelect && pins.length <= 6 ? { text: p.name, className: 'map-label', color: 'inherit', fontSize: '13px', fontWeight: '500' } : undefined,
      });
      marker.addListener('click', () => handlers.current.onSelect?.(p.id));
      marker.addListener('dragend', () => {
        const to = marker.getPosition();
        if (to) handlers.current.onPick?.(to.lat(), to.lng());
      });
      return [circle, marker];
    });
    // Fit once per set of gates. Moving one pin must not move the map away.
    const ids = pins.map((p) => p.id).join();
    if (pins.length === 1 && fitted.current !== ids) {
      map.setCenter({ lat: pins[0].lat, lng: pins[0].lng });
      map.setZoom(17);
    } else if (pins.length && fitted.current !== ids) {
      const bounds = new google.maps.LatLngBounds();
      pins.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
      map.fitBounds(bounds, 70);
    }
    fitted.current = ids;
    return () => shapes.forEach((s) => { google.maps.event.clearInstanceListeners(s); s.setMap(null); });
    // `key` stands for the pins.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, canPick, canSelect]);

  return <div ref={box} className="map" dir="ltr" role="region" aria-label={label} />;
}
