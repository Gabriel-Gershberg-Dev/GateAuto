import type { WebGate, WebList, WebSystem } from '../../functions/src/types';
import i18n from './i18n';
import { gateautoWeb } from './firebase';

export type { WebGate, WebList, WebSystem };
export type Invite = {
  code: string;
  fromName: string;
  toEmail: string | null;
  status: string;
  gates: Array<{ deviceId: string; name: string }>;
};
export type Vault = { gates: WebGate[]; systems: WebSystem[]; lists: WebList[]; hidden: number; incoming: Invite[] };

type Actions = {
  vault: [object, Vault];
  refresh: [object, Vault & { warning: string | null }];
  open: [{ gateId: string }, { lastOpenedAt: number }];
  rename: [{ gateId: string; name: string }, Vault];
  pin: [{ gateId: string; lat: number; lng: number }, Vault];
  remove: [{ gateIds: string[] }, Vault];
  restoreHidden: [object, Vault];
  saveLists: [{ lists: WebList[] }, { lists: WebList[] }];
  saveOrder: [{ order: string[] }, object];
  linkStart: [object, { uuid: string; qr: string }];
  linkWait: [{ uuid: string }, { linked: boolean }];
  importAccount: [{ json: string }, Vault];
  unlink: [{ systemId: string }, Vault];
  inviteList: [{ deviceIds: string[] }, { invites: Invite[] }];
  inviteCreate: [{ gateIds: string[]; email?: string }, { code: string }];
  invitePreview: [{ code: string }, { invite: Invite }];
  inviteAccept: [{ code: string }, Vault];
  inviteDecline: [{ code: string }, Vault];
  inviteRevoke: [{ code: string }, object];
};

export async function call<A extends keyof Actions>(action: A, data: Actions[A][0]): Promise<Actions[A][1]> {
  const res = await gateautoWeb({ ...data, action });
  return res.data as Actions[A][1];
}

const AUTH: Record<string, string> = {
  'auth/email-already-in-use': 'auth.errEmailInUse',
  'auth/invalid-email': 'auth.errInvalidEmail',
  'auth/weak-password': 'auth.errWeakPassword',
  'auth/invalid-credential': 'auth.errBadCreds',
  'auth/wrong-password': 'auth.errBadCreds',
  'auth/user-not-found': 'auth.errBadCreds',
  'auth/credential-already-in-use': 'auth.errCredInUse',
  'auth/network-request-failed': 'auth.errNetwork',
  'auth/too-many-requests': 'web.tooFast',
  'auth/popup-blocked': 'web.popupBlocked',
};

/** A sentence for the person, in their language. */
export function errText(e: unknown): string {
  const err = e as { code?: string; message?: string; details?: { key?: string; params?: object; palGate?: boolean } };
  if (err?.details?.key) return i18n.t(err.details.key, { ...err.details.params });
  if (err?.details?.palGate) return `PalGate: ${err.message}`;
  if (!navigator.onLine) return i18n.t('web.offline');
  if (err?.code && AUTH[err.code]) return i18n.t(AUTH[err.code]);
  if (err?.code?.startsWith('auth/')) return i18n.t('auth.errFailed');
  return i18n.t('web.failed');
}

/** True when the person closed the Google window themselves. */
export const wasCancelled = (e: unknown) =>
  ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes((e as { code?: string })?.code ?? '');
