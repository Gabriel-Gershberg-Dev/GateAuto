import { lazy, Suspense, useState } from 'react';

export type MapPin = { id: string; name: string; lat: number; lng: number; radius: number };
/** With `onPick`, a click or a dragged pin gives the new place. */
export type MapProps = { pins: MapPin[]; onPick?: (lat: number, lng: number) => void; onSelect?: (id: string) => void; label: string };

const GoogleMap = lazy(() => import('./GoogleMap'));
const LeafletMap = lazy(() => import('./LeafletMap'));
let google = Boolean(import.meta.env.VITE_GOOGLE_MAPS_KEY);

/** Google Maps, as in the phone app. OpenStreetMap takes over if Google can't be used. */
export default function MapView(props: MapProps) {
  const [useGoogle, setUseGoogle] = useState(google);
  return (
    <Suspense fallback={<div className="map" />}>
      {useGoogle ? <GoogleMap {...props} onFail={() => { google = false; setUseGoogle(false); }} /> : <LeafletMap {...props} />}
    </Suspense>
  );
}
