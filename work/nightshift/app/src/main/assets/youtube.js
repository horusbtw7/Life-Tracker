const YouTubeTracker = (() => {
  const STORE_KEY = 'horus.youtube.v1';
  const MAX_SNAPSHOTS = 180;
  const AUTO_REFRESH_MS = 30 * 60 * 1000;
  let ui, phone, lastVersion, opened = '', lastAutoCheck = 0;

  const $ = id => document.getElementById(id);
  const esc = v => ui ? ui.esc(v) : String(v ?? '');

  function normalizeHandle(raw) {
    const input = String(raw || '').trim();
    if (!input) return '';
    if (/^@?[A-Za-z0-9._-]{3,30}$/.test(input)) {
      return '@' + input.replace(/^@/, '').toLowerCase();
    }
    try {
      const url = new URL(/^https?:/i.test(input) ? input : 'https://' + input);
      const host = url.hostname.toLowerCase();
      if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host) || url.username || url.password) return '';
      const m = url.pathname.match(/^\/@([A-Za-z0-9._-]{3,30})(?:\/|$)/);
      return m ? '@' + m[1].toLowerCase() : '';
    } catch { return ''; }
  }

  function parseCompactNumber(raw) {
    if (raw == null) return null;
    const s = String(raw).trim().replace(/,/g, '');
    const m = s.match(/^([0-9]+(?:\.[0-9]+)?)\s*([KMBkmb]?)$/);
    if (!m) return null;
    const mult = m[2].toUpperCase() === 'K' ? 1e3 : m[2].toUpperCase() === 'M' ? 1e6 : m[2].toUpperCase() === 'B' ? 1e9 : 1;
    return Math.round(Number(m[1]) * mult);
  }

  function formatCount(n, display = '') {
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) return n.toLocaleString('en-US');
    if (display) return String(display);
    return '—';
  }

  function formatCompact(n, display = '') {
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) {
      if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
      if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
      if (n >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
      return n.toLocaleString('en-US');
    }
    if (display) return String(display);
    return '—';
  }

  function formatDelta(delta) {
    if (delta == null || !Number.isFinite(delta)) return '—';
    if (delta === 0) return '0';
    return (delta > 0 ? '+' : '−') + Math.abs(delta).toLocaleString('en-US');
  }

  function validMetric(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0;
  }

  function diffField(curr, prev, field) {
    return curr && prev && validMetric(curr[field]) && validMetric(prev[field]) ? curr[field] - prev[field] : null;
  }

  function computeChanges(snapshots, now = Date.now()) {
    const list = (Array.isArray(snapshots) ? snapshots : [])
      .filter(s => s && Number.isFinite(s.t))
      .sort((a, b) => a.t - b.t);
    const latest = list[list.length - 1] || null;
    const prev = list.length >= 2 ? list[list.length - 2] : null;
    const findSince = ms => {
      const target = now - ms;
      let candidate = null;
      for (const s of list) {
        if (s.t <= target) candidate = s;
        else break;
      }
      // If no snapshot is older than target, compare against earliest snapshot when there are >=2 snapshots.
      return candidate || (list.length >= 2 && list[0] !== latest && now - list[0].t >= ms * 0.2 ? list[0] : null);
    };
    const pack = base => base && latest ? {
      subs: diffField(latest, base, 'subs'),
      views: diffField(latest, base, 'views'),
      videos: diffField(latest, base, 'videos')
    } : { subs: null, views: null, videos: null };
    return {
      last: pack(prev),
      day: pack(findSince(86400000)),
      week: pack(findSince(7 * 86400000)),
      month: pack(findSince(30 * 86400000))
    };
  }

  function recordSnapshot(channel, reading, now = Date.now()) {
    const ch = { ...channel };
    if (reading.title) ch.title = reading.title;
    if (reading.handle) ch.handle = normalizeHandle(reading.handle) || ch.handle;
    const subs = validMetric(reading.subs) ? reading.subs : (validMetric(ch.subs) ? ch.subs : -1);
    const views = validMetric(reading.views) ? reading.views : (validMetric(ch.views) ? ch.views : -1);
    const videos = validMetric(reading.videos) ? reading.videos : (validMetric(ch.videos) ? ch.videos : -1);
    ch.subs = subs;
    ch.views = views;
    ch.videos = videos;
    ch.subsDisplay = reading.subsDisplay || '';
    ch.source = reading.source || 'public';
    ch.checked = now;
    delete ch.error;
    const snaps = Array.isArray(ch.snapshots) ? [...ch.snapshots] : [];
    const entry = { t: now, subs, views, videos, source: ch.source };
    const last = snaps[snaps.length - 1];
    if (last && last.subs === subs && last.views === views && last.videos === videos && now - last.t < 60000) {
      snaps[snaps.length - 1] = entry;
    } else {
      snaps.push(entry);
    }
    ch.snapshots = snaps.length > MAX_SNAPSHOTS ? snaps.slice(snaps.length - MAX_SNAPSHOTS) : snaps;
    return ch;
  }

  function buildSparkline(snapshots, width = 280, height = 40) {
    const pts = (Array.isArray(snapshots) ? snapshots : []).filter(s => validMetric(s?.subs));
    if (pts.length < 2) return '';
    const vals = pts.map(p => p.subs);
    const min = Math.min(...vals), max = Math.max(...vals);
    const pad = 4, innerW = width - pad * 2, innerH = height - pad * 2;
    const range = max - min;
    const coords = pts.map((p, i) => {
      const x = pad + (i / (pts.length - 1)) * innerW;
      const y = range === 0 ? height / 2 : pad + innerH - ((p.subs - min) / range) * innerH;
      return x.toFixed(1) + ',' + y.toFixed(1);
    });
    const trend = vals[vals.length - 1] - vals[0];
    const cls = trend > 0 ? 'yt-up' : trend < 0 ? 'yt-down' : 'yt-flat';
    return `<svg class="yt-spark ${cls}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords.join(' ')}"/></svg>`;
  }

  function read() {
    if (phone) return JSON.parse(phone.ytState());
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      return {
        channels: Array.isArray(saved.channels) ? saved.channels : [],
        hasApiKey: !!saved.hasApiKey,
        refreshing: false,
        message: ''
      };
    } catch { return { channels: [], hasApiKey: false, refreshing: false, message: '' }; }
  }

  function writePreview(channels, hasApiKey = false) {
    localStorage.setItem(STORE_KEY, JSON.stringify({ channels, hasApiKey }));
  }

  function change(op, val = '') {
    let error = '';
    if (phone) {
      error = phone.ytChange(op, val);
    } else {
      const s = read();
      let list = s.channels;
      if (op === 'add') {
        const handle = normalizeHandle(val);
        if (!handle) error = 'Enter a valid YouTube @handle (e.g. @horusbtw).';
        else if (list.some(c => c.handle.toLowerCase() === handle.toLowerCase())) error = 'Already tracking ' + handle + '.';
        else { list.push({ handle, title: handle, subs: -1, views: -1, videos: -1, snapshots: [], error: 'Preview mode — live fetch runs in the Android app.' }); writePreview(list, s.hasApiKey); }
      } else if (op === 'remove') {
        list = list.filter(c => c.handle.toLowerCase() !== val.toLowerCase());
        writePreview(list, s.hasApiKey);
      } else if (op === 'setKey') {
        writePreview(list, true);
      } else if (op === 'clearKey') {
        writePreview(list, false);
      } else if (op === 'refresh' || op === 'refreshAll') {
        ui.toast('Live YouTube refresh runs in the Android app');
        return true;
      }
    }
    if (error) {
      if ($('formerror')) ui.fail(error);
      else ui.toast(error);
      return false;
    }
    ui.closeSheet();
    ui.render();
    return true;
  }

  function age(t) {
    if (!t) return 'Never';
    const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
    return mins < 1 ? 'Just now' : mins < 60 ? mins + 'm ago' : mins < 1440 ? Math.floor(mins / 60) + 'h ago' : Math.floor(mins / 1440) + 'd ago';
  }

  function deltaBadge(d) {
    const cls = d > 0 ? 'yt-up' : d < 0 ? 'yt-down' : 'yt-flat';
    return `<span class="yt-delta ${cls}">${esc(formatDelta(d))}</span>`;
  }

  function card(ch) {
    const delta = computeChanges(ch.snapshots).last;
    const initial = (ch.title || ch.handle || 'Y').replace(/^@/, '')[0]?.toUpperCase() || 'Y';
    const badge = ch.source === 'api' ? 'API' : ch.source === 'public' ? 'Public' : '';
    const spark = buildSparkline(ch.snapshots);
    return `<article class="yt-card" data-yt-channel="${esc(ch.handle)}">
      <button class="yt-card-head" data-yt-open="${esc(ch.handle)}" aria-label="Open ${esc(ch.title || ch.handle)} stats">
        <span class="yt-avatar" aria-hidden="true">${esc(initial)}</span>
        <span class="yt-id"><strong>${esc(ch.title || ch.handle)}</strong><small>${esc(ch.handle)}${ch.checked ? ' · ' + esc(age(ch.checked)) : ''}${badge ? ' · ' + badge : ''}</small></span>
      </button>
      ${ch.error ? `<p class="yt-err">${esc(ch.error)}</p>` : ''}
      <div class="yt-stats">
        <div><small>Subscribers</small><strong>${esc(formatCompact(ch.subs, ch.subsDisplay))}</strong>${deltaBadge(delta.subs)}</div>
        <div><small>Views</small><strong>${esc(formatCompact(ch.views))}</strong>${deltaBadge(delta.views)}</div>
        <div><small>Videos</small><strong>${esc(formatCompact(ch.videos))}</strong>${deltaBadge(delta.videos)}</div>
      </div>
      ${spark ? `<div class="yt-spark-wrap">${spark}</div>` : ''}
    </article>`;
  }

  function page() {
    lastVersion = phone?.ytVersion();
    const s = read();
    const channels = s.channels || [];
    if (phone && channels.length && !s.refreshing && Date.now() - lastAutoCheck > 60000) {
      const stale = channels.some(ch => !ch.checked || Date.now() - ch.checked > AUTO_REFRESH_MS);
      if (stale) {
        lastAutoCheck = Date.now();
        phone.ytChange('refreshAll', '');
      }
    }
    const modeLabel = !phone ? 'Preview only' : s.refreshing ? 'Refreshing…' : s.hasApiKey ? 'YouTube API connected' : 'Public mode';
    return `<div class="cs-heading"><h1>YouTube</h1><small>${channels.length}</small><button class="primary" data-yt-add>${ui.icon('plus', 16)} Channel</button></div>
      <div class="tracker-state">
        <div class="cs-tools"><strong>${esc(modeLabel)}</strong>
        ${channels.length ? '<button data-yt-refresh-all>Refresh all</button>' : ''}
        ${phone ? `<button data-yt-setup>${s.hasApiKey ? 'API key' : 'Add API key'}</button>` : ''}</div>
        ${!s.hasApiKey && phone ? '<p class="hint">Public mode reads channel pages and may abbreviate counts. Add a free YouTube Data API v3 key for exact views, videos and live reliability.</p>' : ''}
        ${s.message ? `<p class="hint">${esc(s.message)}</p>` : ''}
      </div>
      ${channels.length ? `<section class="yt-list">${channels.map(card).join('')}</section>` : `<div class="empty"><div class="emptyicon">${ui.icon('youtube', 24)}</div><h2>Track your first channel</h2><p>Enter a YouTube @handle to follow subscribers, views, videos and growth over time.</p><button class="secondary" data-yt-example>Track @horusbtw</button></div>`}`;
  }

  function detailSheet(handle) {
    const ch = read().channels.find(c => c.handle.toLowerCase() === handle.toLowerCase());
    if (!ch) return;
    opened = ch.handle;
    const changes = computeChanges(ch.snapshots);
    const snaps = [...(ch.snapshots || [])].sort((a, b) => b.t - a.t);
    const spark = buildSparkline(ch.snapshots, 320, 64);
    const fmtStamp = t => {
      const d = new Date(t);
      return ui.fmt(d, { month: 'short', day: 'numeric' }) + ' · ' + [d.getHours(), d.getMinutes()].map(x => String(x).padStart(2, '0')).join(':');
    };
    const historyRows = snaps.slice(0, 30).map((snap, i) => {
      const older = snaps[i + 1];
      const sd = older ? diffField(snap, older, 'subs') : null;
      const vd = older ? diffField(snap, older, 'views') : null;
      return `<div class="yt-hist-row"><span>${esc(fmtStamp(snap.t))}</span><span>${esc(formatCompact(snap.subs))} ${deltaBadge(sd)}</span><span>${esc(formatCompact(snap.views))} ${deltaBadge(vd)}</span></div>`;
    }).join('');
    ui.openSheet({ kind: 'yt' }, esc(ch.title || ch.handle), `<div class="yt-detail">
      <div class="cs-tools"><strong>${esc(ch.handle)}</strong>
        <button data-yt-refresh="${esc(ch.handle)}">Refresh</button>
        <button data-yt-link="${esc(ch.handle)}">YouTube ↗</button>
      </div>
      ${ch.error ? `<p class="error">${esc(ch.error)}</p>` : ''}
      <div class="yt-stats">
        <div><small>Subscribers</small><strong>${esc(formatCount(ch.subs, ch.subsDisplay))}</strong></div>
        <div><small>Total views</small><strong>${esc(formatCount(ch.views))}</strong></div>
        <div><small>Videos</small><strong>${esc(formatCount(ch.videos))}</strong></div>
      </div>
      ${spark ? `<div class="yt-spark-wrap yt-spark-lg">${spark}</div>` : '<p class="hint">Refresh over time to build a subscriber trend chart.</p>'}
      <h3>Growth summary</h3>
      <div class="yt-grid-changes">
        <div class="yt-change-head"><span>Period</span><span>Subs</span><span>Views</span><span>Videos</span></div>
        ${[['Last check', changes.last], ['24 hours', changes.day], ['7 days', changes.week], ['30 days', changes.month]].map(([label, c]) =>
          `<div class="yt-change-row"><span>${label}</span>${deltaBadge(c.subs)}${deltaBadge(c.views)}${deltaBadge(c.videos)}</div>`
        ).join('')}
      </div>
      <h3>Snapshot history</h3>
      ${historyRows ? `<div class="yt-hist"><div class="yt-hist-row yt-hist-head"><span>Time</span><span>Subs</span><span>Views</span></div>${historyRows}</div>` : '<p class="hint">No snapshots saved yet.</p>'}
      <button class="danger" data-yt-remove="${esc(ch.handle)}">Stop tracking</button>
    </div>`);
  }

  function setupSheet() {
    const s = read();
    ui.openSheet({ kind: 'yt' }, 'YouTube API key', `<form id="yt-setup" class="fields">
      <p class="sub">Optional: add a YouTube Data API v3 key from Google Cloud Console for exact view/video counts and reliable live updates. It stays only in Horus 0.1%’s private storage.</p>
      <label class="field"><span class="fieldtitle">${s.hasApiKey ? 'Replace API key' : 'YouTube Data API v3 key'}</span><input type="password" class="control" id="yt-key" autocomplete="off" autocapitalize="none" required></label>
      <div id="formerror" class="error" role="alert"></div>
      <div class="sheetactions">${s.hasApiKey ? '<button type="button" class="danger" data-yt-clear-key>Remove key</button>' : ''}<button class="primary">Save</button></div>
    </form>`);
  }

  function attach(api) {
    ui = api;
    phone = window.Phone?.ytState ? window.Phone : null;
    document.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const a = b.dataset;
      if ('ytAdd' in a || 'ytExample' in a) {
        return ui.openSheet({ kind: 'yt' }, 'Track YouTube channel', `<form id="yt-add-form" class="fields">
          <label class="field"><span class="fieldtitle">YouTube @handle or channel URL</span><input id="yt-handle" class="control" required value="${'ytExample' in a ? '@horusbtw' : ''}" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="@horusbtw"></label>
          <p class="hint">Stats and timestamped snapshots stay stored locally on your phone.</p>
          <div id="formerror" class="error" role="alert"></div>
          <button class="primary">Track channel</button>
        </form>`);
      }
      if ('ytSetup' in a) return setupSheet();
      if ('ytClearKey' in a) return change('clearKey');
      if ('ytRefreshAll' in a) { if (change('refreshAll')) ui.toast('Refreshing channels…'); return; }
      if ('ytRefresh' in a) { if (change('refresh', a.ytRefresh)) ui.toast('Refreshing ' + a.ytRefresh + '…'); return; }
      if ('ytOpen' in a) return detailSheet(a.ytOpen);
      if ('ytLink' in a) {
        const clean = a.ytLink.replace(/^@/, '');
        if (phone?.ytLink) return phone.ytLink(a.ytLink);
        window.open('https://www.youtube.com/@' + encodeURIComponent(clean), '_blank', 'noopener');
        return;
      }
      if ('ytRemove' in a) {
        if (!a.confirm) { a.confirm = 'yes'; b.textContent = 'Confirm removal'; return; }
        return change('remove', a.ytRemove);
      }
    });
    document.addEventListener('submit', e => {
      if (e.target.id === 'yt-add-form') {
        e.preventDefault();
        const handle = normalizeHandle($('yt-handle').value);
        if (!handle) return ui.fail('Enter a valid YouTube @handle (e.g. @horusbtw).', 'yt-handle');
        change('add', handle);
      }
      if (e.target.id === 'yt-setup') {
        e.preventDefault();
        const key = $('yt-key').value.trim();
        if (!key) return ui.fail('Paste a valid YouTube Data API v3 key.', 'yt-key');
        change('setKey', key);
      }
    });
  }

  function refresh() {
    if (!phone) return;
    const current = phone.ytVersion();
    if (current === lastVersion) return;
    lastVersion = current;
    if (document.querySelector('.yt-detail') && opened) detailSheet(opened);
    else ui.render();
  }

  return { attach, page, refresh, normalizeHandle, parseCompactNumber, formatCount, formatCompact, formatDelta, computeChanges, recordSnapshot, buildSparkline };
})();
if (typeof module !== 'undefined') module.exports = YouTubeTracker;
