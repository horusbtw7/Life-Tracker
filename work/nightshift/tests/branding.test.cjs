const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const mainDir = path.resolve(__dirname, '../app/src/main');
const read = rel => fs.readFileSync(path.join(mainDir, rel), 'utf8');

test('AndroidManifest preserves package ID, bumps versionCode, renames label to Horus 0.1%, and uses mipmap icons', () => {
  const xml = read('AndroidManifest.xml');
  assert.match(xml, /package="com\.nightshift\.planner"/);
  assert.match(xml, /android:versionCode="19"/);
  assert.match(xml, /android:versionName="1\.18"/);
  assert.match(xml, /android:label="Horus 0\.1%"/);
  assert.match(xml, /android:icon="@mipmap\/ic_launcher"/);
  assert.match(xml, /android:roundIcon="@mipmap\/ic_launcher_round"/);
  assert.doesNotMatch(xml, /android:label="Nightshift/i);
});

test('user-facing HTML, JS, Java, and widget labels use Horus 0.1% while storage keys stay intact', () => {
  assert.match(read('assets/index.html'), /<title>Horus 0\.1%<\/title>/);
  assert.match(read('assets/index.html'), /horus-icon\.png/);
  assert.match(read('assets/widget.html'), /<title>Horus 0\.1% · Widgets<\/title>/);
  assert.match(read('assets/app.js'), /const storeKey = 'nightshift\.planner\.v1';/);
  assert.match(read('assets/preferences.js'), /const storageKey = key => 'nightshift\.' \+ key;/);
  assert.match(read('java/com/nightshift/planner/FaceitService.java'), /"Horus 0\.1% · CS2"/);
  assert.match(read('java/com/nightshift/planner/Reminders.java'), /optString\("title", "Horus 0\.1%"\)/);
  assert.match(read('java/com/nightshift/planner/WidgetRows.java'), /Open Horus 0\.1% to view your planner/);
  for (const rel of ['res/layout/planner_widget.xml', 'res/layout/widget_tall.xml', 'res/layout/widget_wide.xml']) {
    assert.match(read(rel), /android:text="Horus 0\.1%"/);
  }
});

test('icon assets exist across adaptive, monochrome, notification, header, and legacy mipmap densities', () => {
  const required = [
    'res/values/colors.xml',
    'res/mipmap-anydpi-v26/ic_launcher.xml',
    'res/mipmap-anydpi-v26/ic_launcher_round.xml',
    'res/drawable-nodpi/ic_launcher_foreground.png',
    'res/drawable-nodpi/ic_launcher_monochrome.png',
    'res/drawable/ic_notification.xml',
    'assets/horus-icon.png',
    ...['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].flatMap(d => [
      `res/mipmap-${d}/ic_launcher.png`,
      `res/mipmap-${d}/ic_launcher_round.png`
    ])
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(mainDir, rel)), `Missing icon asset: ${rel}`);
  }
  assert.ok(!fs.existsSync(path.join(mainDir, 'res/drawable/app_icon.xml')), 'Stale Nightshift moon app_icon.xml should be removed');
});

test('FaceitService has exactly one pre-notify scoreboard enrichment block and no verbose Match ID BigText', () => {
  const svc = read('java/com/nightshift/planner/FaceitService.java');
  const matches = svc.match(/hasBothScores\(m\.optString\("score"\)\)/g) || [];
  assert.equal(matches.length, 1);
  assert.doesNotMatch(svc, /Match ID · /);
  assert.match(svc, /FaceitData\.notificationTitle\(name,m\)/);
  assert.match(svc, /FaceitData\.notificationBody\(m\)/);
});
