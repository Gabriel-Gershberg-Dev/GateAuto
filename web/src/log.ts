/** What this browser opened. Kept here only, per account. */
export type LogRow = { at: number; name: string; ok: boolean; detail?: string };
const key = (uid: string) => `gateauto.log.${uid}`;

export function readLog(uid: string): LogRow[] {
  try {
    const rows = JSON.parse(localStorage.getItem(key(uid)) ?? '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export function addLog(uid: string, row: LogRow) {
  try {
    localStorage.setItem(key(uid), JSON.stringify([row, ...readLog(uid)].slice(0, 100)));
  } catch {
    // Full or blocked storage must not stop a gate from opening.
  }
}

export const clearLog = (uid: string) => localStorage.removeItem(key(uid));
