const HorusPrefs = (() => {
  const NAV_KEY = 'horus.navOrder.v1';
  const DISPLAY_KEY = 'horus.display.v1';
  const GRAIN_KEY = 'horus.grain.v1';
  const DEFAULT_TABS = ['schedule', 'cs2', 'medicine', 'workout', 'tasks', 'subscriptions', 'youtube'];
  const GRAIN_SIZES = ['fine', 'medium', 'coarse'];
  const GRAIN_TILE_PX = { fine: 96, medium: 160, coarse: 240 };

  function normalizeNavOrder(saved, defaults = DEFAULT_TABS) {
    const valid = new Set(defaults);
    const result = [];
    const seen = new Set();
    if (Array.isArray(saved)) {
      for (const id of saved) {
        if (typeof id === 'string' && valid.has(id) && !seen.has(id)) {
          result.push(id);
          seen.add(id);
        }
      }
    }
    for (const id of defaults) {
      if (!seen.has(id)) {
        result.push(id);
        seen.add(id);
      }
    }
    return result;
  }

  function moveTab(order, fromIndex, toIndex) {
    const list = Array.isArray(order) ? [...order] : [...DEFAULT_TABS];
    if (list.length < 2) return list;
    const from = Math.max(0, Math.min(list.length - 1, Math.trunc(fromIndex)));
    const to = Math.max(0, Math.min(list.length - 1, Math.trunc(toIndex)));
    if (from === to) return list;
    const [item] = list.splice(from, 1);
    list.splice(to, 0, item);
    return list;
  }

  function loadNavOrder(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try {
      const raw = storage ? storage.getItem(NAV_KEY) : null;
      return normalizeNavOrder(raw ? JSON.parse(raw) : null);
    } catch { return [...DEFAULT_TABS]; }
  }

  function saveNavOrder(order, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    const normalized = normalizeNavOrder(order);
    try {
      if (storage) storage.setItem(NAV_KEY, JSON.stringify(normalized));
    } catch { /* Keep in-memory order for this session. */ }
    return normalized;
  }

  function normalizeDisplay(value) {
    const hidden = DEFAULT_TABS.filter(id => Array.isArray(value?.hidden) && value.hidden.includes(id));
    return {
      hidden: hidden.length === DEFAULT_TABS.length ? [] : hidden,
      startWith: typeof value?.startWith === 'string' ? value.startWith : ''
    };
  }

  function loadDisplay(storage = globalThis.localStorage) {
    try { return normalizeDisplay(JSON.parse(storage.getItem(DISPLAY_KEY))); }
    catch { return normalizeDisplay(null); }
  }

  function saveDisplay(value, storage = globalThis.localStorage) {
    const normalized = normalizeDisplay(value);
    storage.setItem(DISPLAY_KEY, JSON.stringify(normalized));
    return normalized;
  }

  function normalizeGrain(input) {
    const raw = input && typeof input === 'object' ? input : {};
    const parsed = Number(raw.intensity);
    const intensity = Number.isFinite(parsed) ? Math.max(0, Math.min(100, Math.round(parsed))) : 0;
    const size = GRAIN_SIZES.includes(raw.size) ? raw.size : 'medium';
    return { intensity, size };
  }

  function grainOpacity(intensity) {
    const clamped = normalizeGrain({ intensity }).intensity;
    // Cap at 0.30 so text and interactive controls stay crisp even at 100%.
    return Number(((clamped / 100) * 0.30).toFixed(4));
  }

  function loadGrain(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    try {
      const raw = storage ? storage.getItem(GRAIN_KEY) : null;
      return normalizeGrain(raw ? JSON.parse(raw) : null);
    } catch { return { intensity: 0, size: 'medium' }; }
  }

  function saveGrain(value, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
    const normalized = normalizeGrain(value);
    try {
      if (storage) storage.setItem(GRAIN_KEY, JSON.stringify(normalized));
    } catch { /* Keep in-memory grain for this session. */ }
    return normalized;
  }

  function applyGrain(value, doc = typeof document !== 'undefined' ? document : null) {
    const g = normalizeGrain(value);
    if (!doc) return g;
    const root = doc.documentElement;
    const layer = doc.getElementById('film-grain');
    root.dataset.grain = g.intensity > 0 ? 'on' : 'off';
    if (layer) {
      layer.style.opacity = String(grainOpacity(g.intensity));
      const px = GRAIN_TILE_PX[g.size] || 160;
      layer.style.backgroundSize = px + 'px ' + px + 'px';
    }
    return g;
  }

  return {
    NAV_KEY,
    GRAIN_KEY,
    DEFAULT_TABS,
    GRAIN_SIZES,
    GRAIN_TILE_PX,
    normalizeNavOrder,
    moveTab,
    loadNavOrder,
    saveNavOrder,
    loadDisplay,
    saveDisplay,
    normalizeGrain,
    grainOpacity,
    loadGrain,
    saveGrain,
    applyGrain
  };
})();
if (typeof module !== 'undefined') module.exports = HorusPrefs;
