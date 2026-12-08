import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

describe('phone APK must not launch CarAppActivity', () => {
  it('plugin strips CarAppActivity instead of making it a launcher', () => {
    const plugin = fs.readFileSync(
      path.join(process.cwd(), 'src', 'platform', 'withAndroidAuto.js'),
      'utf8',
    );
    assert.ok(plugin.includes("'tools:node': 'remove'"));
    assert.ok(plugin.includes('androidx.car.app.activity.CarAppActivity'));
    assert.ok(plugin.includes('android.hardware.type.automotive'));
    assert.ok(plugin.includes("'tools:node': 'remove'"));
    assert.ok(
      !plugin.includes(
        "category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }]",
      ),
    );
  });

  it('built manifest does not expose CarAppActivity as MAIN/LAUNCHER', () => {
    const manifestPath = path.join(
      process.cwd(),
      'android',
      'app',
      'src',
      'main',
      'AndroidManifest.xml',
    );
    if (!fs.existsSync(manifestPath)) return;
    const xml = fs.readFileSync(manifestPath, 'utf8');
    const carLine = xml
      .split(/\r?\n/)
      .find((line) => line.includes('androidx.car.app.activity.CarAppActivity'));
    assert.ok(carLine, 'CarAppActivity should be explicitly removed');
    assert.ok(carLine.includes('tools:node="remove"'));
    assert.ok(!carLine.includes('android.intent.category.LAUNCHER'));
    assert.ok(xml.includes('android:name=".MainActivity"'));
  });

  it('searching notice still pins MainActivity', () => {
    const java = fs.readFileSync(
      path.join(
        process.cwd(),
        'src',
        'platform',
        'android-keepalive',
        'MonitoringNotice.java',
      ),
      'utf8',
    );
    assert.ok(java.includes('com.gateauto.app.MainActivity'));
    assert.ok(!java.includes('getLaunchIntentForPackage('));
  });
});

describe('Android Auto HUD & unified hidden gates list', () => {
  const carFiles = [
    'GateAutoCarAppService.java',
    'GateAutoCarSession.java',
    'GateAutoCarScreen.java',
    'CarHudArtwork.java',
    'CarGateModel.java',
    'CarHiddenGatesScreen.java',
  ];

  it('registers every Android Auto Java file in plugin and copy script', () => {
    const plugin = fs.readFileSync(
      path.join(process.cwd(), 'src', 'platform', 'withAndroidAuto.js'),
      'utf8',
    );
    const copyScript = fs.readFileSync(
      path.join(process.cwd(), 'scripts', 'copy-native-java.mjs'),
      'utf8',
    );
    for (const file of carFiles) {
      const srcPath = path.join(process.cwd(), 'src', 'platform', 'android-auto', file);
      assert.ok(fs.existsSync(srcPath), `missing ${file}`);
      assert.ok(plugin.includes(`'${file}'`), `withAndroidAuto.js missing ${file}`);
      assert.ok(copyScript.includes(`'${file}'`), `copy-native-java.mjs missing ${file}`);
    }
  });

  it('persists hidden gate IDs in KeepAlivePrefs', () => {
    const prefs = fs.readFileSync(
      path.join(process.cwd(), 'src', 'platform', 'android-keepalive', 'KeepAlivePrefs.java'),
      'utf8',
    );
    assert.ok(prefs.includes('KEY_CAR_HIDDEN_GATES'));
    assert.ok(prefs.includes('carHiddenGateIds('));
    assert.ok(prefs.includes('hideCarGates('));
    assert.ok(prefs.includes('unhideCarGates('));
    assert.ok(prefs.includes('clearCarHiddenGates('));
  });

  it('keeps gate icon visible while opening, removes auto toggle, and merges hidden list', () => {
    const home = fs.readFileSync(
      path.join(process.cwd(), 'src', 'platform', 'android-auto', 'GateAutoCarScreen.java'),
      'utf8',
    );
    const hidden = fs.readFileSync(
      path.join(process.cwd(), 'src', 'platform', 'android-auto', 'CarHiddenGatesScreen.java'),
      'utf8',
    );
    assert.ok(!home.includes('.setLoading(true)'));
    assert.ok(!home.includes('"Auto on"'));
    assert.ok(!home.includes('onToggleAutoOpen'));
    assert.ok(home.includes('CarHiddenGatesScreen'));
    assert.ok(home.includes('CardStyle.OPENING'));
    assert.ok(hidden.includes('SectionedItemList'));
    assert.ok(hidden.includes('setToggle('));
    assert.ok(hidden.includes('clearCarHiddenGates('));
  });
});
