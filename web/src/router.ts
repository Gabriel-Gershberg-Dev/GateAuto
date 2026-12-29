import { useSyncExternalStore } from 'react';

/** Small hash router: `#/gate/<id>`. The browser's Back button just works. */
let depth = 0;
const read = () => location.hash.slice(1) || '/';
const subscribe = (fn: () => void) => {
  addEventListener('hashchange', fn);
  return () => removeEventListener('hashchange', fn);
};

export function go(path: string) {
  if (path === read()) return;
  depth += 1;
  location.hash = path;
}

export function back() {
  if (depth > 0) {
    depth -= 1;
    history.back();
  } else {
    location.replace('#/');
  }
}

export function useRoute(): { name: string; arg: string } {
  const path = useSyncExternalStore(subscribe, read);
  const [, name = '', arg = ''] = path.split('/');
  let decoded = '';
  try {
    decoded = decodeURIComponent(arg);
  } catch {
    // A broken link opens the home screen.
  }
  return { name, arg: decoded };
}

export const gatePath = (id: string) => `/gate/${encodeURIComponent(id)}`;
export const sharePath = (ids: string[]) => `/share/${encodeURIComponent(JSON.stringify(ids))}`;
