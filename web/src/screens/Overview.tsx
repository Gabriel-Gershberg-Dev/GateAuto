import { useTranslation } from 'react-i18next';
import MapView from '../Map';
import { gatePath, go } from '../router';
import { gateName, useSession } from '../session';
import { Barrier } from '../icons';

/** Wide screens only: every pinned gate on one map, next to the list. */
export default function Overview() {
  const { t } = useTranslation();
  const { vault } = useSession();
  const pins = vault.gates.flatMap((g) =>
    g.lat != null && g.lng != null ? [{ id: g.id, name: gateName(g), lat: g.lat, lng: g.lng, radius: g.radiusMeters }] : [],
  );
  if (pins.length === 0) return <div className="overview-empty"><Barrier size={52} waves /><p>{t('web.mapPick')}</p></div>;
  return <div className="overview"><MapView label={t('web.allGates')} pins={pins} onSelect={(id) => go(gatePath(id))} /></div>;
}
