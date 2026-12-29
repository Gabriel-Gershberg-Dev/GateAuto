import type { PalGateCredentials } from '../../src/palgate/types';

/** A gate as the web app sees it. Never carries PalGate tokens. */
export type WebGate = {
  id: string;
  deviceId: string;
  systemId: string | null;
  origin: 'linked' | 'shared';
  sharedInviteCode: string | null;
  sharedFromName: string | null;
  name: string;
  nameOverride: string | null;
  /** The phone's Auto-open switch for this gate. Display only on the web. */
  enabled: boolean;
  lat: number | null;
  lng: number | null;
  radiusMeters: number;
  cooldownMs: number;
  holdEnabled: boolean;
  holdMs: number;
  bluetooth: {
    required: boolean;
    devices: Array<{ name?: string; address?: string }>;
  };
  lastOpenedAt: number | null;
  lastResult: string | null;
  shareDisabled: boolean;
  /** Where the row lives: the phone's cloud copy, or added on the web. */
  source: 'phone' | 'web';
};

export type SystemRow = {
  id: string;
  label: string;
  origin: 'linked' | 'shared';
  allowedDeviceIds: string[] | null;
  source: 'phone' | 'web';
  credentials: PalGateCredentials;
};

export type WebSystem = {
  id: string;
  label: string;
  origin: 'linked' | 'shared';
  source: 'phone' | 'web';
  phoneTail: string;
};

export type WebList = {
  id: string;
  name: string;
  gateIds: string[];
  expanded: boolean;
};

/** What the web keeps about one gate, apart from the phone's own record. */
export type GateOverlay = {
  nameOverride?: string | null;
  hidden?: boolean;
  lastOpenedAt?: number | null;
  lastResult?: string | null;
  /** Full row, only for gates that were added on the web. */
  own?: Partial<WebGate>;
};
