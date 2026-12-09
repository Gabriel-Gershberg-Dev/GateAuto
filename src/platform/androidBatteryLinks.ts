import { Linking, Platform } from 'react-native';

const PACKAGE = 'com.gateauto.app';

async function tryOpenUrl(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

async function trySendIntent(action: string): Promise<boolean> {
  if (Platform.OS !== 'android' || typeof Linking.sendIntent !== 'function') {
    return false;
  }
  try {
    await Linking.sendIntent(action);
    return true;
  } catch {
    return false;
  }
}

/** App info screen (One UI: Settings → Apps → GateAuto). */
export async function openAppDetailsSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    const opened = await tryOpenUrl(
      `intent:#Intent;action=android.settings.APPLICATION_DETAILS_SETTINGS;data=package:${PACKAGE};end`,
    );
    if (opened) return;
  }
  await Linking.openSettings();
}

/**
 * App battery page (Unrestricted / Optimized / Restricted) when available,
 * else the ignore-optimizations prompt, else app details.
 */
export async function openBatteryUnrestrictedPrompt(): Promise<void> {
  if (Platform.OS !== 'android') {
    await Linking.openSettings();
    return;
  }

  if (
    await tryOpenUrl(
      `intent:#Intent;action=android.settings.APP_BATTERY_SETTINGS;data=package:${PACKAGE};end`,
    )
  ) {
    return;
  }

  const requested = await tryOpenUrl(
    `intent:#Intent;action=android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS;data=package:${PACKAGE};end`,
  );
  if (requested) return;

  if (await trySendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS')) {
    return;
  }

  await openAppDetailsSettings();
}

/** Xiaomi, Redmi and POCO stop swiped-away apps unless Autostart is on and the app is locked in recents. */
export function isXiaomiFamilyPhone(): boolean {
  if (Platform.OS !== 'android') return false;
  const c = Platform.constants as { Manufacturer?: string; Brand?: string };
  const name = `${c.Manufacturer ?? ''} ${c.Brand ?? ''}`.toLowerCase();
  return name.includes('xiaomi') || name.includes('redmi') || name.includes('poco');
}

/** MIUI / HyperOS Autostart list. Falls back to app details. */
export async function openXiaomiAutostart(): Promise<void> {
  const candidates = [
    'intent:#Intent;component=com.miui.securitycenter/com.miui.permcenter.autostart.AutoStartManagementActivity;end',
    'intent:#Intent;action=miui.intent.action.OP_AUTO_START;category=android.intent.category.DEFAULT;end',
  ];
  for (const url of candidates) {
    if (await tryOpenUrl(url)) return;
  }
  await openAppDetailsSettings();
}

/**
 * Samsung Device Care / battery screens (One UI). Falls back to app details.
 */
export async function openSamsungDeviceCareBattery(): Promise<void> {
  if (Platform.OS !== 'android') {
    await Linking.openSettings();
    return;
  }

  const candidates = [
    'intent:#Intent;component=com.samsung.android.lool/com.samsung.android.sm.battery.ui.BatteryActivity;end',
    'intent:#Intent;component=com.samsung.android.lool/com.samsung.android.sm.ui.battery.BatteryActivity;end',
    'intent:#Intent;component=com.samsung.android.sm/com.samsung.android.sm.ui.battery.BatteryActivity;end',
  ];

  for (const url of candidates) {
    if (await tryOpenUrl(url)) return;
  }

  await openAppDetailsSettings();
}
