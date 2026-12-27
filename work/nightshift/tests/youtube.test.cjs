const test = require('node:test');
const assert = require('node:assert/strict');
const YT = require('../app/src/main/assets/youtube.js');

test('normalizeHandle accepts handles and YouTube URLs and rejects invalid inputs', () => {
  assert.equal(YT.normalizeHandle('@horusbtw'), '@horusbtw');
  assert.equal(YT.normalizeHandle('HorusBTW'), '@horusbtw');
  assert.equal(YT.normalizeHandle('https://www.youtube.com/@HorusBTW/videos'), '@horusbtw');
  assert.equal(YT.normalizeHandle('youtube.com/@my_channel.1'), '@my_channel.1');
  assert.equal(YT.normalizeHandle(''), '');
  assert.equal(YT.normalizeHandle('ab'), '');
  assert.equal(YT.normalizeHandle('https://evil.example/@horusbtw'), '');
  assert.equal(YT.normalizeHandle('horus btw'), '');
});

test('parseCompactNumber and format helpers handle K/M/B and missing values safely', () => {
  assert.equal(YT.parseCompactNumber('1,234'), 1234);
  assert.equal(YT.parseCompactNumber('12.4K'), 12400);
  assert.equal(YT.parseCompactNumber('1.5M'), 1500000);
  assert.equal(YT.parseCompactNumber('2B'), 2000000000);
  assert.equal(YT.parseCompactNumber('invalid'), null);
  assert.equal(YT.formatCount(12345), '12,345');
  assert.equal(YT.formatCount(-1, '12.4K'), '12.4K');
  assert.equal(YT.formatCount(-1, ''), '—');
  assert.equal(YT.formatCompact(15400), '15.4K');
  assert.equal(YT.formatCompact(2500000), '2.5M');
  assert.equal(YT.formatDelta(120), '+120');
  assert.equal(YT.formatDelta(-5), '−5');
  assert.equal(YT.formatDelta(0), '0');
  assert.equal(YT.formatDelta(null), '—');
});

test('recordSnapshot tracks history, deduplicates same-minute identical readings, and computes deltas', () => {
  const t0 = Date.parse('2026-12-20T00:00:00Z');
  const day = 86400000;
  let ch = { handle: '@horusbtw', title: '@horusbtw', subs: -1, views: -1, videos: -1, snapshots: [] };
  ch = YT.recordSnapshot(ch, { title: 'Horusbtw', subs: 1000, views: 50000, videos: 20, source: 'api' }, t0);
  ch = YT.recordSnapshot(ch, { subs: 1000, views: 50000, videos: 20, source: 'api' }, t0 + 30000);
  assert.equal(ch.snapshots.length, 1);

  ch = YT.recordSnapshot(ch, { subs: 1120, views: 54000, videos: 21, source: 'api' }, t0 + day);
  ch = YT.recordSnapshot(ch, { subs: 1250, views: 60000, videos: 22, source: 'api' }, t0 + 2 * day);
  assert.equal(ch.snapshots.length, 3);

  const changes = YT.computeChanges(ch.snapshots, t0 + 2 * day);
  assert.deepEqual(changes.last, { subs: 130, views: 6000, videos: 1 });
  assert.deepEqual(changes.day, { subs: 130, views: 6000, videos: 1 });
  assert.equal(changes.week.subs, 250);
});

test('buildSparkline handles empty, single, flat, and rising series safely', () => {
  assert.equal(YT.buildSparkline([]), '');
  assert.equal(YT.buildSparkline([{ t: 1, subs: 100 }]), '');
  const flat = YT.buildSparkline([{ t: 1, subs: 100 }, { t: 2, subs: 100 }]);
  assert.match(flat, /yt-flat/);
  const up = YT.buildSparkline([{ t: 1, subs: 100 }, { t: 2, subs: 200 }]);
  assert.match(up, /yt-up/);
  const down = YT.buildSparkline([{ t: 1, subs: 200 }, { t: 2, subs: 100 }]);
  assert.match(down, /yt-down/);
});
