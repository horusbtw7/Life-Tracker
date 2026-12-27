const test = require('node:test');
const assert = require('node:assert/strict');
const Prefs = require('../app/src/main/assets/horus-prefs.js');

function memStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v))
  };
}

test('default bottom bar order preserves original 6 tabs with YouTube appended', () => {
  assert.deepEqual(Prefs.DEFAULT_TABS, ['schedule', 'cs2', 'medicine', 'workout', 'tasks', 'subscriptions', 'youtube']);
  assert.deepEqual(Prefs.normalizeNavOrder(null), Prefs.DEFAULT_TABS);
  assert.deepEqual(Prefs.normalizeNavOrder('bad'), Prefs.DEFAULT_TABS);
});

test('normalizeNavOrder removes duplicates/unknowns and appends missing tabs cleanly', () => {
  const saved = ['medicine', 'unknown_old', 'schedule', 'medicine', 'tasks'];
  assert.deepEqual(
    Prefs.normalizeNavOrder(saved),
    ['medicine', 'schedule', 'tasks', 'cs2', 'workout', 'subscriptions', 'youtube']
  );
});

test('moveTab moves items safely and load/save persist in new storage key', () => {
  const moved = Prefs.moveTab(Prefs.DEFAULT_TABS, 2, 5); // medicine right past subscriptions
  assert.equal(moved[5], 'medicine');
  assert.equal(moved.length, 7);
  const clamped = Prefs.moveTab(Prefs.DEFAULT_TABS, 0, -3);
  assert.deepEqual(clamped, Prefs.DEFAULT_TABS);

  const store = memStorage();
  Prefs.saveNavOrder(moved, store);
  assert.equal(store.getItem(Prefs.NAV_KEY), JSON.stringify(moved));
  assert.deepEqual(Prefs.loadNavOrder(store), moved);
});

test('film grain defaults, clamps out-of-range values, validates size, and persists', () => {
  assert.deepEqual(Prefs.normalizeGrain(null), { intensity: 0, size: 'medium' });
  assert.deepEqual(Prefs.normalizeGrain({ intensity: -20, size: 'huge' }), { intensity: 0, size: 'medium' });
  assert.deepEqual(Prefs.normalizeGrain({ intensity: 185, size: 'fine' }), { intensity: 100, size: 'fine' });
  assert.deepEqual(Prefs.normalizeGrain({ intensity: NaN, size: 'coarse' }), { intensity: 0, size: 'coarse' });
  assert.equal(Prefs.grainOpacity(0), 0);
  assert.equal(Prefs.grainOpacity(100), 0.3);
  assert.equal(Prefs.grainOpacity(50), 0.15);

  const store = memStorage();
  assert.deepEqual(Prefs.loadGrain(store), { intensity: 0, size: 'medium' });
  Prefs.saveGrain({ intensity: 35, size: 'fine' }, store);
  assert.deepEqual(Prefs.loadGrain(store), { intensity: 35, size: 'fine' });
  assert.ok(store.getItem(Prefs.GRAIN_KEY));
});
