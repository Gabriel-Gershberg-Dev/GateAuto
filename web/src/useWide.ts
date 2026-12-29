import { useSyncExternalStore } from 'react';

const query = matchMedia('(min-width: 900px)');
/** Two columns: the gates stay on the side and the other screens open next to them. */
export const useWide = () =>
  useSyncExternalStore(
    (fn) => { query.addEventListener('change', fn); return () => query.removeEventListener('change', fn); },
    () => query.matches,
  );
