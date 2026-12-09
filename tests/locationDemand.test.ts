import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  listedCarConnectedForAutoGates,
  needsContinuousLocation,
} from '../src/data/locationDemand';

describe('needsContinuousLocation', () => {
  it('is off when Auto-open is off', () => {
    assert.equal(
      needsContinuousLocation({
        armed: false,
        gates: [{ autoEnabled: true, btRequired: false }],
        listedCarConnected: true,
      }),
      false,
    );
  });

  it('is off when every gate is manual', () => {
    assert.equal(
      needsContinuousLocation({
        armed: true,
        gates: [{ autoEnabled: false, btRequired: false }],
        listedCarConnected: false,
      }),
      false,
    );
  });

  it('stays on when any auto-on gate is proximity-only', () => {
    assert.equal(
      needsContinuousLocation({
        armed: true,
        gates: [
          { autoEnabled: true, btRequired: false },
          { autoEnabled: true, btRequired: true },
        ],
        listedCarConnected: false,
      }),
      true,
    );
  });

  it('waits for the listed car when every auto-on gate requires Bluetooth', () => {
    const gates = [
      { autoEnabled: false, btRequired: false },
      { autoEnabled: true, btRequired: true },
      { autoEnabled: true, btRequired: true },
    ];
    assert.equal(
      needsContinuousLocation({ armed: true, gates, listedCarConnected: false }),
      false,
    );
    assert.equal(
      needsContinuousLocation({ armed: true, gates, listedCarConnected: true }),
      true,
    );
  });

  it('ignores auto-on gates that have no pin', () => {
    assert.equal(
      needsContinuousLocation({
        armed: true,
        gates: [{ autoEnabled: true, btRequired: false, hasPin: false }],
        listedCarConnected: false,
      }),
      false,
    );
  });

  it('counts only a listed car, not random headphones', () => {
    const gates = [
      {
        autoEnabled: true,
        btRequired: true,
        listedAddresses: ['AA:BB:CC:DD:EE:FF'],
        listedNames: ['Audi MMI'],
      },
    ];
    assert.equal(
      listedCarConnectedForAutoGates(gates, ['00:11:22:33:44:55'], ['buds']),
      false,
    );
    assert.equal(
      listedCarConnectedForAutoGates(gates, ['aa:bb:cc:dd:ee:ff'], ['Audi MMI']),
      true,
    );
  });
});

describe('LocationDemand.java stays in sync with the spec', () => {
  const javaDir = path.join(
    process.cwd(),
    'src',
    'platform',
    'android-keepalive',
  );
  const demand = fs.readFileSync(path.join(javaDir, 'LocationDemand.java'), 'utf8');
  const module = fs.readFileSync(path.join(javaDir, 'KeepAliveModule.java'), 'utf8');
  const receiver = fs.readFileSync(path.join(javaDir, 'BtConnectReceiver.java'), 'utf8');
  const monitoring = fs.readFileSync(path.join(javaDir, 'MonitoringService.java'), 'utf8');

  it('waits for a listed car before starting GPS when every auto gate requires Bluetooth', () => {
    assert.ok(demand.includes('UNKNOWN does not'));
    assert.ok(demand.includes('isDemandAuto'));
    assert.ok(demand.includes('requiresListedCar'));
    assert.ok(demand.includes('allowStartLocationFgs'));
    assert.ok(module.includes('LocationDemand.sync('));
    assert.ok(receiver.includes('LocationDemand.sync('));
    assert.ok(monitoring.includes('waiting for listed car Bluetooth'));
  });

  it('applies a sync that lands while another one is running', () => {
    const body = demand.slice(demand.indexOf('public static void sync('));
    assert.ok(body.includes('pending.set(true);'));
    assert.ok(body.includes('while (pending.getAndSet(false))'));
    assert.ok(!body.includes('if (!syncing.compareAndSet(false, true)) return;'));
  });

  it('drops GPS and fences while waiting for the car, and keeps a quiet hold only on Xiaomi', () => {
    const locked = demand.slice(demand.indexOf('private static void syncLocked'));
    const idle = locked.slice(locked.lastIndexOf('ApproachSampler.stop();'));
    assert.ok(idle.includes('GeofenceRegistrar.unregister(ctx);'));
    assert.ok(idle.includes('MonitoringService.stop(ctx);'));
    assert.ok(idle.includes('quietHold(ctx)'));
    assert.ok(idle.includes('HoldService.ensureQuiet(ctx);'));
    assert.ok(idle.includes('HoldService.stop(ctx);'));
    assert.ok(idle.includes('!MonitoringService.isRunning()'));
    assert.ok(!idle.includes('MonitoringService.start'));
    assert.ok(demand.includes('isXiaomiFamily'));
    assert.ok(demand.includes('redmi'));
    assert.ok(demand.includes('poco'));
    const rose = locked.slice(locked.indexOf('gpsRose'), locked.indexOf('} else if (fences)'));
    assert.ok(rose.includes('pollNearbySoon'));
    assert.ok(rose.includes('ApproachSampler.startForCar'));
    assert.ok(!rose.includes('isXiaomiFamily()'));
    const hold = fs.readFileSync(path.join(javaDir, 'HoldService.java'), 'utf8');
    const ensure = hold.slice(
      hold.indexOf('public static void ensure('),
      hold.indexOf('public static void ensureQuiet'),
    );
    assert.ok(ensure.includes('LocationDemand.needsContinuousLocation(app)'));
    assert.ok(!ensure.includes('quietHold'));
    assert.ok(ensure.includes('MonitoringService.isForeground()'));
    assert.ok(!ensure.includes('MonitoringService.isRunning()'));
    const receiver = fs.readFileSync(path.join(javaDir, 'KeepAliveReceiver.java'), 'utf8');
    assert.ok(receiver.includes('quiet hold — car not connected yet'));
    const walkingRecover = receiver.slice(
      receiver.indexOf('needsPlayFences'),
      receiver.indexOf('quiet hold — car not connected yet'),
    );
    assert.ok(walkingRecover.includes('pollNearby'));
  });

  it('keeps a backup GPS stream while the location service is down', () => {
    const sampler = fs.readFileSync(path.join(javaDir, 'ApproachSampler.java'), 'utf8');
    const backup = sampler.slice(
      sampler.indexOf('public static void startBackup'),
      sampler.indexOf('public static void startForCar'),
    );
    assert.ok(backup.includes('LocationDemand.needsContinuousLocation(context)'));
    assert.ok(backup.includes('MonitoringService.isForeground()'));
    assert.ok(sampler.includes('BACKUP_FAR_INTERVAL_MS = 5_000L'));
    assert.ok(sampler.includes('becomeBackupLocked'));
    const hold = fs.readFileSync(path.join(javaDir, 'HoldService.java'), 'utf8');
    assert.ok(hold.includes('if (gps) ApproachSampler.startBackup(this);'));
    const receiver = fs.readFileSync(path.join(javaDir, 'KeepAliveReceiver.java'), 'utf8');
    assert.ok(receiver.includes('ApproachSampler.startBackup(app);'));
    assert.ok(monitoring.includes('if (foreground) ApproachSampler.stop();'));
    assert.ok(monitoring.includes('ApproachSampler.startBackup(this);'));
    const locked = demand.slice(demand.indexOf('private static void syncLocked'));
    assert.ok(locked.includes('ApproachSampler.startBackup(ctx)'));
  });

  it('never reads location for a Bluetooth device that is not a listed car', () => {
    const open = fs.readFileSync(path.join(javaDir, 'PalGateNativeOpen.java'), 'utf8');
    const bt = open.slice(
      open.indexOf('public static void openFromBluetooth'),
      open.indexOf('public static void pollNearby(Context context)'),
    );
    assert.ok(bt.indexOf('requestCurrentOrLast(context)') > bt.indexOf('is not a listed car'));
    const wake = open.slice(open.indexOf('public static void onFenceWake'));
    assert.ok(
      wake.indexOf('needsPlayFences') < wake.indexOf('currentLocation(context, true)'),
    );
  });

  it('a sticky MonitoringService restart without demand starts no fences or GPS', () => {
    const onCreate = monitoring.slice(
      monitoring.indexOf('public void onCreate()'),
      monitoring.indexOf('private boolean demanded()'),
    );
    assert.ok(onCreate.includes('if (demanded()) startWatching();'));
    assert.ok(!onCreate.includes('startLocationUpdates('));
    assert.ok(!onCreate.includes('GeofenceRegistrar.register('));
  });
});

describe('Expo geofences on Android', () => {
  const geo = fs.readFileSync(path.join(process.cwd(), 'src', 'geo', 'geofencing.ts'), 'utf8');

  it('are never registered next to the native Play fences', () => {
    assert.ok(geo.includes('!needLocation || hasNativeKeepAlive()'));
  });

  it('remove themselves when a leftover one fires', () => {
    for (const fn of ['handleGeofenceEnter', 'handleGeofenceExit']) {
      const body = geo.slice(geo.indexOf(`export async function ${fn}`));
      assert.ok(body.indexOf('dropLeftoverExpoFences()') < body.indexOf('isMonitoringLive()'));
    }
  });
});
