import { NativeModules, Platform } from 'react-native';

type GateAutoApkInstallNative = {
  getInstalledVersionCode(): Promise<number>;
  getInstallerPackageName?(): Promise<string>;
  getInstalledVersionName?(): Promise<string>;
  canRequestPackageInstalls(): Promise<boolean>;
  openInstallPermissionSettings(): Promise<boolean>;
  downloadAndInstall(url: string): Promise<boolean>;
};

export type PlayUpdateResult =
  | 'accepted'
  | 'dismissed'
  | 'installing'
  | 'unavailable'
  | 'failed'
  | 'no-activity'
  | 'idle'
  | 'busy';

type GateAutoPlayUpdateNative = {
  startPlayUpdate(): Promise<string>;
  resumePlayUpdate(): Promise<string>;
};

function getPlayUpdate(): GateAutoPlayUpdateNative | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules.GateAutoPlayUpdate as GateAutoPlayUpdateNative | undefined;
  return mod ?? null;
}

function asPlayUpdateResult(value: string): PlayUpdateResult {
  if (
    value === 'accepted' ||
    value === 'dismissed' ||
    value === 'installing' ||
    value === 'failed' ||
    value === 'no-activity' ||
    value === 'idle' ||
    value === 'busy'
  ) {
    return value;
  }
  return 'unavailable';
}

/** Play's own update screen. "unavailable" when this install is not from Play. */
export async function startPlayInAppUpdate(): Promise<PlayUpdateResult> {
  const native = getPlayUpdate();
  if (!native?.startPlayUpdate) return 'unavailable';
  try {
    return asPlayUpdateResult(String(await native.startPlayUpdate()));
  } catch {
    return 'failed';
  }
}

/** Continue a Play update the user already accepted. */
export async function resumePlayInAppUpdate(): Promise<PlayUpdateResult> {
  const native = getPlayUpdate();
  if (!native?.resumePlayUpdate) return 'unavailable';
  try {
    return asPlayUpdateResult(String(await native.resumePlayUpdate()));
  } catch {
    return 'failed';
  }
}

function getNative(): GateAutoApkInstallNative | null {
  if (Platform.OS !== 'android') return null;
  const mod = NativeModules.GateAutoApkInstall as
    | GateAutoApkInstallNative
    | undefined;
  return mod ?? null;
}

export function hasApkInstaller(): boolean {
  return getNative() != null;
}

export async function getInstalledVersionCode(): Promise<number> {
  const native = getNative();
  if (native?.getInstalledVersionCode) {
    try {
      const code = await native.getInstalledVersionCode();
      if (Number.isFinite(code) && code > 0) return Math.trunc(code);
    } catch {
      /* fall through */
    }
  }
  return 0;
}

/** Empty when the native module is missing or the install has no installer. */
export async function getInstallerPackageName(): Promise<string> {
  const native = getNative();
  if (!native?.getInstallerPackageName) return '';
  try {
    return String((await native.getInstallerPackageName()) ?? '').trim();
  } catch {
    return '';
  }
}

/** Android PackageManager versionName — not expoConfig.version. */
export async function getInstalledVersionName(): Promise<string> {
  const native = getNative();
  if (native?.getInstalledVersionName) {
    try {
      return String((await native.getInstalledVersionName()) ?? '').trim();
    } catch {
      /* fall through */
    }
  }
  return '';
}

export async function canRequestPackageInstalls(): Promise<boolean> {
  const native = getNative();
  if (!native?.canRequestPackageInstalls) return false;
  try {
    return await native.canRequestPackageInstalls();
  } catch {
    return false;
  }
}

export async function openInstallPermissionSettings(): Promise<void> {
  const native = getNative();
  if (!native?.openInstallPermissionSettings) return;
  await native.openInstallPermissionSettings();
}

export async function downloadAndInstallApk(url: string): Promise<void> {
  const native = getNative();
  if (!native?.downloadAndInstall) {
    throw new Error('APK installer is not in this build.');
  }
  await native.downloadAndInstall(url);
}
