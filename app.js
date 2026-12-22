(() => {
'use strict';

/* ------------------------------------------------------------------ *
 *  Helpers
 * ------------------------------------------------------------------ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ *
 *  Country list: which map shapes count as "countries" and what we call them
 * ------------------------------------------------------------------ */
const ABBR = { rep: 'republic', dem: 'democratic', is: 'islands', st: 'saint', herz: 'herzegovina',
  eq: 'equatorial', s: 'south', n: 'north', w: 'west', gren: 'grenadines', barb: 'barbuda', vin: 'vincent' };

function norm(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[.'’]/g, '').replace(/-/g, ' ')
    .split(/\s+/).filter(Boolean).map(t => ABBR[t] || t)
    .filter(t => t !== 'the' && t !== 'of').join(' ');
}

// [display name, ...other spellings the map data might use]
const CANON = [
 ['Afghanistan'],['Albania'],['Algeria'],['Andorra'],['Angola'],['Antigua and Barbuda'],['Argentina'],['Armenia'],
 ['Australia'],['Austria'],['Azerbaijan'],['Bahamas'],['Bahrain'],['Bangladesh'],['Barbados'],['Belarus'],
 ['Belgium'],['Belize'],['Benin'],['Bhutan'],['Bolivia'],['Bosnia and Herzegovina'],['Botswana'],['Brazil'],
 ['Brunei'],['Bulgaria'],['Burkina Faso'],['Burundi'],['Cambodia'],['Cameroon'],['Canada'],['Cape Verde','Cabo Verde'],
 ['Central African Republic'],['Chad'],['Chile'],['China'],['Colombia'],['Comoros'],['Republic of the Congo','Congo'],
 ['Costa Rica'],['Croatia'],['Cuba'],['Cyprus'],['Czechia','Czech Republic'],['Democratic Republic of the Congo'],
 ['Denmark'],['Djibouti'],['Dominica'],['Dominican Republic'],['Ecuador'],['Egypt'],['El Salvador'],
 ['Equatorial Guinea'],['Eritrea'],['Estonia'],['Eswatini','Swaziland'],['Ethiopia'],['Fiji'],['Finland'],
 ['France'],['Gabon'],['Gambia'],['Georgia'],['Germany'],['Ghana'],['Greece'],['Grenada'],['Guatemala'],
 ['Guinea'],['Guinea-Bissau'],['Guyana'],['Haiti'],['Honduras'],['Hungary'],['Iceland'],['India'],['Indonesia'],
 ['Iran'],['Iraq'],['Ireland'],['Israel'],['Italy'],['Ivory Coast',"Côte d'Ivoire"],['Jamaica'],['Japan'],
 ['Jordan'],['Kazakhstan'],['Kenya'],['Kiribati'],['Kosovo'],['Kuwait'],['Kyrgyzstan'],['Laos'],['Latvia'],
 ['Lebanon'],['Lesotho'],['Liberia'],['Libya'],['Liechtenstein'],['Lithuania'],['Luxembourg'],['Madagascar'],
 ['Malawi'],['Malaysia'],['Maldives'],['Mali'],['Malta'],['Marshall Islands'],['Mauritania'],['Mauritius'],
 ['Mexico'],['Micronesia','Fed. Sts. Micronesia'],['Moldova'],['Monaco'],['Mongolia'],['Montenegro'],['Morocco'],
 ['Mozambique'],['Myanmar','Burma'],['Namibia'],['Nauru'],['Nepal'],['Netherlands'],['New Zealand'],['Nicaragua'],
 ['Niger'],['Nigeria'],['North Korea'],['North Macedonia','Macedonia'],['Norway'],['Oman'],['Pakistan'],['Palau'],
 ['Palestine'],['Panama'],['Papua New Guinea'],['Paraguay'],['Peru'],['Philippines'],['Poland'],['Portugal'],
 ['Qatar'],['Romania'],['Russia'],['Rwanda'],['Saint Kitts and Nevis'],['Saint Lucia'],
 ['Saint Vincent and the Grenadines'],['Samoa'],['San Marino'],['São Tomé and Príncipe'],['Saudi Arabia'],
 ['Senegal'],['Serbia'],['Seychelles'],['Sierra Leone'],['Singapore'],['Slovakia'],['Slovenia'],['Solomon Islands'],
 ['Somalia'],['South Africa'],['South Korea'],['South Sudan'],['Spain'],['Sri Lanka'],['Sudan'],['Suriname'],
 ['Sweden'],['Switzerland'],['Syria'],['Taiwan'],['Tajikistan'],['Tanzania'],['Thailand'],['Timor-Leste','East Timor'],
 ['Togo'],['Tonga'],['Trinidad and Tobago'],['Tunisia'],['Turkey','Türkiye'],['Turkmenistan'],['Tuvalu'],['Uganda'],
 ['Ukraine'],['United Arab Emirates'],['United Kingdom'],['United States','United States of America'],['Uruguay'],
 ['Uzbekistan'],['Vanuatu'],['Vatican City','Vatican'],['Venezuela'],['Vietnam'],['Yemen'],['Zambia'],['Zimbabwe']
];
const CANON_INDEX = new Map();
for (const [display, ...alts] of CANON) for (const n of [display, ...alts]) CANON_INDEX.set(norm(n), display);

// Used only if the map's names don't match the list above (safety net).
const FALLBACK_SKIP = ['antarctic','north cyprus','somaliland','west sahara','falkland','buffer','bank','reef',
  'spratly','siachen','guantanamo','baikonur','dhekelia','akrotiri','no mans','coral sea','ashmore','clipperton',
  'indian ocean','heard','south geo','bouvet'];

/* ------------------------------------------------------------------ *
 *  TopoJSON decoding (so we need no external map library)
 * ------------------------------------------------------------------ */
function decodeTopo(topo) {
  const t = topo.transform;
  const arcs = topo.arcs.map(a => {
    let x = 0, y = 0;
    return a.map(p => {
      if (t) { x += p[0]; y += p[1]; return [x * t.scale[0] + t.translate[0], y * t.scale[1] + t.translate[1]]; }
      return [p[0], p[1]];
    });
  });
  const ring = idxs => {
    const pts = [];
    for (const i of idxs) {
      const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
      for (let j = pts.length ? 1 : 0; j < a.length; j++) pts.push(a[j]);
    }
    return pts;
  };
  const objName = topo.objects.countries ? 'countries' : Object.keys(topo.objects)[0];
  const geoms = topo.objects[objName].geometries || [];
  return geoms.map(g => {
    let polys = [];
    if (g.type === 'Polygon') polys = [g.arcs.map(ring)];
    else if (g.type === 'MultiPolygon') polys = g.arcs.map(p => p.map(ring));
    return { id: g.id, name: (g.properties && g.properties.name) || '', polys };
  }).filter(f => f.polys.length);
}

/* ------------------------------------------------------------------ *
 *  Map view: projection, drawing, pan / pinch / zoom
 * ------------------------------------------------------------------ */
const WORLD = 1000;                         // world is a WORLD x WORLD square (Mercator)
const px = lon => (lon + 180) / 360 * WORLD;
const py = lat => { const l = clamp(lat, -85, 85) * Math.PI / 180; return (1 - Math.log(Math.tan(Math.PI / 4 + l / 2)) / Math.PI) / 2 * WORLD; };
const Y_TOP = py(84), Y_BOT = py(-58);

const COL = { ocean: '#08111e', land: '#1e335c', border: '#2e4a7c', gold: '#e8b84a', goldEdge: '#fff2c4', ring: '#e8b84a' };

const MapView = {
  list: [], hl: null, ready: false,
  canvas: null, ctx: null, W: 0, H: 0, dpr: 1,
  view: { cx: WORLD / 2, cy: (Y_TOP + Y_BOT) / 2, k: 1 },
  anim: null, raf: 0,

  build(features) {
    // Rings that cross the date line jump from lon 180 to -180, which would draw a stripe across the
    // whole map. Make longitudes continuous instead; the map is then drawn again wrapped round the edge.
    const unwrap = ring => {
      let prev = null, off = 0;
      return ring.map(([lo, la]) => {
        if (prev !== null) { const d = lo - prev; if (d > 180) off -= 360; else if (d < -180) off += 360; }
        prev = lo; return [lo + off, la];
      });
    };
    this.list = features.map(f => {
      const path = new Path2D();
      let bb = [Infinity, Infinity, Infinity, Infinity].map((v, i) => i < 2 ? Infinity : -Infinity);
      const parts = [];
      for (const poly of f.polys) {
        const rings = poly.map(unwrap);
        const outer = rings[0].map(([lo, la]) => [px(lo), py(la)]);
        let a = 0, pb = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = 0; i < outer.length; i++) {
          const [x1, y1] = outer[i], [x2, y2] = outer[(i + 1) % outer.length];
          a += x1 * y2 - x2 * y1;
          pb = [Math.min(pb[0], x1), Math.min(pb[1], y1), Math.max(pb[2], x1), Math.max(pb[3], y1)];
        }
        parts.push({ area: Math.abs(a / 2), bb: pb });
        for (const r of rings) {
          r.forEach(([lo, la], i) => { const x = px(lo), y = py(la); i ? path.lineTo(x, y) : path.moveTo(x, y); bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x), Math.max(bb[3], y)]; });
          path.closePath();
        }
      }
      // Focus box: the biggest piece plus any pieces close to it (ignores far-off islands / date-line slivers).
      parts.sort((p, q) => q.area - p.area);
      const main = parts[0].bb, mw = main[2] - main[0], mh = main[3] - main[1];
      const ex = Math.max(mw, mh) * 0.6 + 3;
      const frame = [main[0] - ex, main[1] - ex, main[2] + ex, main[3] + ex];
      let fb = main.slice();
      for (const p of parts.slice(1)) {
        if (p.bb[2] < frame[0] || p.bb[0] > frame[2] || p.bb[3] < frame[1] || p.bb[1] > frame[3]) continue;
        fb = [Math.min(fb[0], p.bb[0]), Math.min(fb[1], p.bb[1]), Math.max(fb[2], p.bb[2]), Math.max(fb[3], p.bb[3])];
      }
      return { name: f.display, path, bb, fb, mid: [(main[0] + main[2]) / 2, (main[1] + main[3]) / 2], size: Math.max(mw, mh) };
    });
    this.ready = true;
  },

  init(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.bindGestures();
  },

  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.round(this.W * this.dpr); this.canvas.height = Math.round(this.H * this.dpr);
    this.view.k = clamp(this.view.k, this.kMin(), this.kMax());
    this.draw();
  },

  kMin() { return Math.min(this.W / WORLD, this.H / (Y_BOT - Y_TOP)) * 0.98 || 0.3; },
  kMax() { return 400; },

  clampView() {
    const v = this.view;
    v.k = clamp(v.k, this.kMin(), this.kMax());
    v.cx = clamp(v.cx, -40, WORLD + 40); v.cy = clamp(v.cy, Y_TOP, Y_BOT);
  },

  draw() {
    if (!this.ready || !this.W) return;
    const { ctx, W, H, dpr, view } = this, k = view.k;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = COL.ocean; ctx.fillRect(0, 0, W, H);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (W / 2 - view.cx * k), dpr * (H / 2 - view.cy * k));
    const x0 = view.cx - W / 2 / k, x1 = view.cx + W / 2 / k, y0 = view.cy - H / 2 / k, y1 = view.cy + H / 2 / k;
    ctx.lineJoin = 'round';
    // Draw the world again beyond either edge so countries on the date line (Russia, Fiji...) look whole.
    const offs = [0];
    if (x0 < 60) offs.push(-WORLD);
    if (x1 > WORLD - 60) offs.push(WORLD);
    const hit = (c, o) => !(c.bb[2] + o < x0 || c.bb[0] + o > x1 || c.bb[3] < y0 || c.bb[1] > y1);
    ctx.fillStyle = COL.land; ctx.strokeStyle = COL.border; ctx.lineWidth = 0.7 / k;
    for (const o of offs) {
      ctx.save(); ctx.translate(o, 0);
      for (const c of this.list) {
        if (c === this.hl || !hit(c, o)) continue;
        ctx.fill(c.path, 'evenodd'); ctx.stroke(c.path);
      }
      ctx.restore();
    }
    const h = this.hl;
    if (h) {
      ctx.fillStyle = COL.gold; ctx.strokeStyle = COL.goldEdge; ctx.lineWidth = 1.2 / k;
      for (const o of offs) {
        if (!hit(h, o)) continue;
        ctx.save(); ctx.translate(o, 0); ctx.fill(h.path, 'evenodd'); ctx.stroke(h.path); ctx.restore();
      }
      // Tiny countries: draw a ring so they can still be found.
      if (h.size * k < 18) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.strokeStyle = COL.ring; ctx.lineWidth = 2.5;
        for (const o of offs) {
          const sx = (h.mid[0] + o - view.cx) * k + W / 2, sy = (h.mid[1] - view.cy) * k + H / 2;
          if (sx < -20 || sx > W + 20) continue;
          ctx.beginPath(); ctx.arc(sx, sy, 16, 0, Math.PI * 2); ctx.stroke();
        }
      }
    }
  },

  requestDraw() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); },

  fitWorld() {
    this.view = { cx: WORLD / 2, cy: (Y_TOP + Y_BOT) / 2, k: this.kMin() };
    this.draw();
  },

  focusTarget(c) {
    // Show the country with plenty of surroundings: view = 2.2x the country plus a fixed margin (about 28 degrees),
    // so small countries show their whole region and big ones still show their neighbours.
    const bw = Math.max(c.fb[2] - c.fb[0], 0.001), bh = Math.max(c.fb[3] - c.fb[1], 0.001);
    const spanW = bw * 2.2 + 78, spanH = bh * 2.2 + 78;
    const k = clamp(Math.min(this.W / spanW, this.H / spanH), this.kMin(), this.kMax());
    return { cx: (c.fb[0] + c.fb[2]) / 2, cy: (c.fb[1] + c.fb[3]) / 2, k };
  },

  focus(c, animate = true) {
    this.hl = c;
    if (!this.W) { this.resize(); }
    const t = this.focusTarget(c);
    this.animateTo(t, animate && !reduceMotion);
  },

  refocus() { if (this.hl) this.animateTo(this.focusTarget(this.hl), !reduceMotion); },

  animateTo(t, animate) {
    cancelAnimationFrame(this.anim);
    if (!animate) { this.view = { ...t }; this.clampView(); this.draw(); return; }
    const s = { ...this.view }, start = performance.now(), dur = 350;
    const step = now => {
      const p = clamp((now - start) / dur, 0, 1), e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      this.view.cx = s.cx + (t.cx - s.cx) * e; this.view.cy = s.cy + (t.cy - s.cy) * e;
      this.view.k = Math.exp(Math.log(s.k) + (Math.log(t.k) - Math.log(s.k)) * e);
      this.draw();
      if (p < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  },

  zoomAt(sx, sy, f) {
    const v = this.view, wx = v.cx + (sx - this.W / 2) / v.k, wy = v.cy + (sy - this.H / 2) / v.k;
    v.k = clamp(v.k * f, this.kMin(), this.kMax());
    v.cx = wx - (sx - this.W / 2) / v.k; v.cy = wy - (sy - this.H / 2) / v.k;
    this.clampView(); this.requestDraw();
  },

  bindGestures() {
    const cv = this.canvas, ptrs = new Map();
    let pinch = null, moved = 0, lastTap = 0, lastPos = null;
    const pos = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId); cancelAnimationFrame(this.anim);
      ptrs.set(e.pointerId, pos(e)); if (ptrs.size === 1) moved = 0;
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: dist(a, b), m: mid(a, b) }; moved += 99; }
    });
    cv.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return;
      const p = pos(e), old = ptrs.get(e.pointerId); ptrs.set(e.pointerId, p);
      if (ptrs.size === 1) {
        this.view.cx -= (p.x - old.x) / this.view.k; this.view.cy -= (p.y - old.y) / this.view.k;
        moved += Math.abs(p.x - old.x) + Math.abs(p.y - old.y);
        this.clampView(); this.requestDraw();
      } else if (ptrs.size === 2 && pinch) {
        const [a, b] = [...ptrs.values()], d = dist(a, b), m = mid(a, b);
        this.view.cx -= (m.x - pinch.m.x) / this.view.k; this.view.cy -= (m.y - pinch.m.y) / this.view.k;
        this.zoomAt(m.x, m.y, d / pinch.d); pinch = { d, m };
      }
    });
    const end = e => {
      if (!ptrs.has(e.pointerId)) return;
      const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (ptrs.size === 0 && moved < 8 && e.type === 'pointerup') {
        const now = performance.now();
        if (now - lastTap < 320 && lastPos && Math.hypot(p.x - lastPos.x, p.y - lastPos.y) < 30) { this.zoomAt(p.x, p.y, 2.2); lastTap = 0; }
        else { lastTap = now; lastPos = p; }
      }
    };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', e => { e.preventDefault(); const p = pos(e); this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
  },

  zoomBy(f) { this.zoomAt(this.W / 2, this.H / 2, f); }
};

/* ------------------------------------------------------------------ *
 *  Loading the map data
 * ------------------------------------------------------------------ */
const CDN_MAP = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';

async function loadTopo() {
  if (window.WORLD_TOPO) return window.WORLD_TOPO;                 // bundled in data/world.js
  for (const url of ['data/countries-50m.json', CDN_MAP]) {        // otherwise download (cached for offline)
    try { const r = await fetch(url); if (r.ok) return await r.json(); } catch (e) { /* try next */ }
  }
  throw new Error('Map not available');
}

function pickCountries(features) {
  const matched = [];
  for (const f of features) {
    const display = CANON_INDEX.get(norm(f.name));
    if (display) matched.push({ ...f, display });
  }
  if (matched.length >= 120) return matched;
  // Names didn't line up: fall back to everything that isn't obviously a non-country.
  return features.filter(f => f.name && !FALLBACK_SKIP.some(s => norm(f.name).includes(s))).map(f => ({ ...f, display: CANON_INDEX.get(norm(f.name)) || f.name }));
}

/* ------------------------------------------------------------------ *
 *  Sound, vibration, wake lock
 * ------------------------------------------------------------------ */
let audioCtx = null;
function beep(freq, dur = 0.12, vol = 0.25) {
  if (!G.cfg.sound) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = freq; o.type = 'sine'; g.gain.value = vol;
    g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* sound is optional */ }
}
const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* optional */ } };
let wakeLock = null;
async function lockScreen() { try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* optional */ } }
function unlockScreen() { try { wakeLock && wakeLock.release(); } catch (e) { /* optional */ } wakeLock = null; }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && G.turn && G.turn.active) lockScreen(); });

/* ------------------------------------------------------------------ *
 *  Game state
 * ------------------------------------------------------------------ */
const GOALS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, Infinity];
const G = {
  cfg: { teams: 2, players: 4, namePlayers: true, nameTeams: false, sound: true, goal: 2, time: 60 },
  countries: [],            // [{name, path, ...}]
  playerNames: [], teamNames: [],
  teams: [], cur: 0, round: 1, deck: [], lastShown: null,
  turn: null, over: false, gaveUp: false, tiebreak: false
};
const goalValue = () => GOALS[G.cfg.goal];

try { Object.assign(G.cfg, JSON.parse(localStorage.getItem('geo-describe-cfg') || '{}')); } catch (e) { /* first run */ }
const saveCfg = () => { try { localStorage.setItem('geo-describe-cfg', JSON.stringify(G.cfg)); } catch (e) { /* optional */ } };

/* ------------------------------------------------------------------ *
 *  Screens
 * ------------------------------------------------------------------ */
function show(id) {
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === 's-' + id));
  const s = $('#s-' + id); if (s) s.scrollTop = 0;
  if (id === 'turn') requestAnimationFrame(() => MapView.resize());
}

function confirmDialog(title, text, ok, cancel) {
  return new Promise(res => {
    $('#mTitle').textContent = title; $('#mText').textContent = text;
    $('#mOk').textContent = ok; $('#mCancel').textContent = cancel;
    $('#modal').hidden = false; $('#mCancel').focus();
    const done = v => { $('#modal').hidden = true; $('#mOk').onclick = $('#mCancel').onclick = null; res(v); };
    $('#mOk').onclick = () => done(true); $('#mCancel').onclick = () => done(false);
  });
}

/* ---------------- Setup ---------------- */
function renderSetup() {
  const c = G.cfg;
  c.teams = clamp(c.teams, 2, 8); c.players = clamp(c.players, c.teams, 40);
  $('#teamsOut').textContent = c.teams; $('#playersOut').textContent = c.players;
  $('#namePlayers').checked = c.namePlayers; $('#nameTeams').checked = c.nameTeams; $('#sound').checked = c.sound;
  $('#goal').value = c.goal; $('#time').value = c.time;
  const g = goalValue();
  $('#goalOut').textContent = g === Infinity ? 'All countries' : g + ' points';
  $('#goalHint').textContent = g === Infinity
    ? 'Ends when every country has been used.'
    : 'Ends after the round in which a team reaches ' + g + '.';
  const t = +c.time; $('#timeOut').textContent = t >= 60 && t % 60 === 0 ? (t / 60) + (t === 60 ? ' minute' : ' minutes') : t + ' seconds';
}

$$('[data-step]').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.step, d = +b.dataset.d;
  if (k === 'teams') { G.cfg.teams = clamp(G.cfg.teams + d, 2, 8); if (G.cfg.players < G.cfg.teams) G.cfg.players = G.cfg.teams; }
  else G.cfg.players = clamp(G.cfg.players + d, G.cfg.teams, 40);
  renderSetup(); saveCfg();
}));
$('#namePlayers').addEventListener('change', e => { G.cfg.namePlayers = e.target.checked; saveCfg(); });
$('#nameTeams').addEventListener('change', e => { G.cfg.nameTeams = e.target.checked; saveCfg(); });
$('#sound').addEventListener('change', e => { G.cfg.sound = e.target.checked; saveCfg(); if (e.target.checked) beep(660, .1); });
$('#goal').addEventListener('input', e => { G.cfg.goal = +e.target.value; renderSetup(); saveCfg(); });
$('#time').addEventListener('input', e => { G.cfg.time = +e.target.value; renderSetup(); saveCfg(); });

$('#toPlayers').addEventListener('click', () => {
  if (G.cfg.namePlayers) {
    const box = $('#playerFields'); box.innerHTML = '';
    for (let i = 0; i < G.cfg.players; i++) {
      const inp = document.createElement('input');
      inp.type = 'text'; inp.placeholder = 'Player ' + (i + 1); inp.maxLength = 24; inp.autocomplete = 'off';
      inp.value = G.playerNames[i] || ''; inp.setAttribute('aria-label', 'Player ' + (i + 1) + ' name');
      box.appendChild(inp);
    }
    show('players');
  } else {
    G.playerNames = Array.from({ length: G.cfg.players }, (_, i) => 'Player ' + (i + 1));
    split(); show('teams');
  }
});
$$('[data-back]').forEach(b => b.addEventListener('click', () => show(b.dataset.back)));

/* ---------------- Players & teams ---------------- */
$('#toTeams').addEventListener('click', () => {
  G.playerNames = $$('#playerFields input').map((inp, i) => inp.value.trim() || 'Player ' + (i + 1));
  split(); show('teams');
});
$('#teamsBack').addEventListener('click', () => { readTeamNames(); show(G.cfg.namePlayers ? 'players' : 'setup'); });

function split() {
  const T = G.cfg.teams;
  G.teams = Array.from({ length: T }, (_, i) => ({ name: G.teamNames[i] || 'Team ' + (i + 1), members: [], score: 0, next: 0 }));
  shuffle([...G.playerNames]).forEach((p, i) => G.teams[i % T].members.push(p));
  renderTeams();
}
function readTeamNames() {
  if (!G.cfg.nameTeams) return;
  $$('#teamList .teamname').forEach((inp, i) => { G.teamNames[i] = inp.value.trim(); if (G.teams[i]) G.teams[i].name = inp.value.trim() || 'Team ' + (i + 1); });
}
function renderTeams() {
  const box = $('#teamList'); box.innerHTML = '';
  G.teams.forEach((t, i) => {
    const card = document.createElement('div'); card.className = 'team';
    if (G.cfg.nameTeams) {
      const inp = document.createElement('input'); inp.className = 'teamname'; inp.type = 'text'; inp.maxLength = 24;
      inp.placeholder = 'Team ' + (i + 1); inp.value = G.teamNames[i] || ''; inp.autocomplete = 'off';
      inp.setAttribute('aria-label', 'Team ' + (i + 1) + ' name'); card.appendChild(inp);
    } else { const h = document.createElement('h3'); h.textContent = t.name; card.appendChild(h); }
    const m = document.createElement('div'); m.className = 'members';
    t.members.forEach(n => { const s = document.createElement('span'); s.textContent = n; m.appendChild(s); });
    card.appendChild(m); box.appendChild(card);
  });
}
$('#reshuffle').addEventListener('click', () => { readTeamNames(); split(); });
$('#startGame').addEventListener('click', () => { readTeamNames(); newGame(false); });

/* ---------------- Game flow ---------------- */
function newGame(keepTeams) {
  G.teams.forEach(t => { t.score = 0; t.next = 0; });
  G.cur = 0; G.round = 1; G.over = false; G.gaveUp = false; G.tiebreak = false; G.turn = null;
  G.deck = shuffle(G.countries.map((_, i) => i)); G.lastShown = null;
  renderPass();
}

function drawCountry() {
  if (!G.deck.length) {
    if (goalValue() === Infinity) return null;
    G.deck = shuffle(G.countries.map((_, i) => i).filter(i => i !== G.lastShown));
  }
  G.lastShown = G.deck.pop();
  return G.countries[G.lastShown];
}

function scoreboard(el, highlightCurrent) {
  el.innerHTML = '';
  const g = goalValue(), max = Math.max(...G.teams.map(t => t.score));
  const base = g === Infinity ? Math.max(max, 10) : g;
  G.teams.forEach((t, i) => {
    const r = document.createElement('div');
    r.className = 'srow' + (max > 0 && t.score === max ? ' lead' : '') + (highlightCurrent && i === G.cur ? ' now' : '');
    const bar = document.createElement('i'); bar.style.width = Math.min(100, t.score / base * 100) + '%';
    const n = document.createElement('span'); n.textContent = t.name;
    const s = document.createElement('b'); s.textContent = t.score;
    r.append(bar, n, s); el.appendChild(r);
  });
}

function currentPlayer() { const t = G.teams[G.cur]; return t.members[t.next % t.members.length]; }

function renderPass() {
  const t = G.teams[G.cur], g = goalValue();
  $('#passRound').textContent = 'Round ' + G.round + (g === Infinity ? '' : ' · first to ' + g);
  $('#passTeam').textContent = t.name;
  $('#passPlayer').textContent = currentPlayer();
  const note = $('#passNote');
  if (G.tiebreak) { note.hidden = false; note.textContent = 'Tied at the top. This extra round decides the winner.'; } else note.hidden = true;
  scoreboard($('#passScores'), true);
  show('pass');
}

$$('.giveup').forEach(b => b.addEventListener('click', giveUp));
async function giveUp() {
  const t = G.turn;
  if (t && t.active) pauseTurn();
  const ok = await confirmDialog('Give up?', 'This ends the game and shows the scores so far.', 'Give up', 'Keep playing');
  if (ok) { stopTurn(); G.gaveUp = true; renderFinal(); }
  else if (t && t.active) resumeTurn();
}

/* ---------------- Turn ---------------- */
let tickTimer = 0;
const fmt = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

$('#startTurn').addEventListener('click', startTurn);
function startTurn() {
  beep(520, .08, .12);                                  // also unlocks audio on iOS
  const total = G.cfg.time * 1000, team = G.teams[G.cur];
  G.turn = { active: true, total, end: Date.now() + total, pausedAt: 0, score: 0, got: [], lastSec: -1, lastTap: 0 };
  $('#turnTeam').textContent = team.name; $('#turnPlayer').textContent = currentPlayer();
  $('#turnScore').textContent = '0';
  const first = drawCountry();
  show('turn'); showCountry(first, false);
  lockScreen(); tick(); clearInterval(tickTimer); tickTimer = setInterval(tick, 100);
}

function flagEmoji(name) {
  const code = window.ISO && window.ISO[name];
  return code ? String.fromCodePoint(...[...code].map(ch => 0x1F1E6 + ch.charCodeAt(0) - 65)) : '';
}

let hintShown = 0, hintList = null;
function resetHints(c) {
  hintShown = 0; hintList = (window.HINTS && window.HINTS[c.name]) || null;
  const box = $('#hintBox'); box.hidden = true; box.innerHTML = '';
  const b = $('#hintBtn'); b.hidden = !hintList; b.disabled = false; b.textContent = 'Hint';
}
$('#hintBtn').addEventListener('click', () => {
  const t = G.turn; if (!hintList || !t || !t.active || t.pausedAt || hintShown >= hintList.length) return;
  const p = document.createElement('p'); p.textContent = hintList[hintShown++];
  const box = $('#hintBox'); box.hidden = false; box.appendChild(p);
  const b = $('#hintBtn');
  if (hintShown >= hintList.length) { b.textContent = 'No more hints'; b.disabled = true; }
  else b.textContent = 'Another hint (' + hintShown + '/' + hintList.length + ')';
});

function showCountry(c, animate = true) {
  resetHints(c);
  $('#skipBtn').disabled = goalValue() === Infinity && G.deck.length === 0;
  $('#countryName').textContent = c.name; $('#countryBox').classList.toggle('long', c.name.length > 16);
  $('#flag').textContent = flagEmoji(c.name);
  MapView.focus(c, animate);
}

function tick() {
  const t = G.turn; if (!t || !t.active || t.pausedAt) return;
  const left = t.end - Date.now();
  $('#clock').textContent = fmt(left);
  $('#clock').classList.toggle('low', left <= 10000);
  $('#barFill').style.transform = 'scaleX(' + clamp(left / t.total, 0, 1) + ')';
  const sec = Math.ceil(left / 1000);
  if (sec !== t.lastSec) { t.lastSec = sec; if (sec <= 5 && sec > 0) beep(880, .09, .2); }
  if (left <= 0) finishTurn('time');
}
function pauseTurn() { const t = G.turn; if (t && t.active && !t.pausedAt) t.pausedAt = Date.now(); }
function resumeTurn() { const t = G.turn; if (t && t.pausedAt) { t.end += Date.now() - t.pausedAt; t.pausedAt = 0; } }
function stopTurn() { clearInterval(tickTimer); unlockScreen(); if (G.turn) G.turn.active = false; }

$('#gotIt').addEventListener('click', () => {
  const t = G.turn; if (!t || !t.active || t.pausedAt) return;
  const now = Date.now(); if (now - t.lastTap < 350) return; t.lastTap = now;   // ignore accidental double taps
  const team = G.teams[G.cur];
  team.score++; t.score++; t.got.push(G.countries[G.lastShown].name);
  $('#turnScore').textContent = t.score; buzz(15); beep(700, .07, .12);
  const next = drawCountry();
  if (!next) return finishTurn('deck');
  showCountry(next);
});

$('#skipBtn').addEventListener('click', () => {
  const t = G.turn; if (!t || !t.active || t.pausedAt) return;
  const now = Date.now(); if (now - t.lastTap < 350) return; t.lastTap = now;
  if (goalValue() === Infinity && G.deck.length === 0) return;     // last country: nothing to skip to
  const skipped = G.lastShown, next = drawCountry();
  if (!next) return;
  G.deck.unshift(skipped);                                          // skipped country comes back at the end of the deck
  buzz(10); beep(400, .06, .1);
  showCountry(next);
});

function finishTurn(reason) {
  const t = G.turn; if (!t || !t.active) return;
  stopTurn();
  beep(300, .5, .3); buzz([200, 80, 200]);
  const team = G.teams[G.cur]; team.next++;

  // Who plays next, and is the game finished?
  let over = reason === 'deck';
  G.cur++;
  if (G.cur >= G.teams.length) {
    G.cur = 0; G.round++;
    const g = goalValue();
    if (g !== Infinity) {
      const max = Math.max(...G.teams.map(x => x.score));
      if (max >= g) { if (G.teams.filter(x => x.score === max).length === 1) over = true; else G.tiebreak = true; }
    }
  }
  G.over = over;

  $('#tuTitle').textContent = reason === 'deck' ? 'Every country used' : "Time's up";
  $('#tuNum').textContent = t.score;
  $('#tuLabel').textContent = (t.score === 1 ? 'point' : 'points') + ' for ' + team.name;
  const list = $('#tuList'); list.innerHTML = '';
  t.got.forEach(n => { const s = document.createElement('span'); s.textContent = n; list.appendChild(s); });
  scoreboard($('#tuScores'), false);
  $('#tuNext').textContent = over ? 'See results' : 'Next team';
  show('timeup');
}
$('#tuNext').addEventListener('click', () => { if (G.over) renderFinal(); else renderPass(); });

/* ---------------- Final ---------------- */
function renderFinal() {
  stopTurn();
  const sorted = [...G.teams].sort((a, b) => b.score - a.score);
  const top = sorted.filter(t => t.score === sorted[0].score);
  $('#finTitle').textContent = G.gaveUp ? 'Game ended early' : 'Game over';
  $('#finWinner').textContent = sorted[0].score === 0 ? 'No points scored'
    : top.length === 1 ? top[0].name + ' wins' : top.map(t => t.name).join(' & ') + ' tie';
  const box = $('#finScores'); box.innerHTML = '';
  const base = Math.max(sorted[0].score, 1);
  sorted.forEach(t => {
    const r = document.createElement('div'); r.className = 'srow' + (t.score === sorted[0].score && t.score > 0 ? ' lead' : '');
    const bar = document.createElement('i'); bar.style.width = (t.score / base * 100) + '%';
    const n = document.createElement('span'); n.textContent = t.name;
    const s = document.createElement('b'); s.textContent = t.score;
    r.append(bar, n, s); box.appendChild(r);
  });
  show('final');
}
$('#rematch').addEventListener('click', () => newGame(true));
$('#newGame').addEventListener('click', () => { G.teamNames = []; renderSetup(); show('setup'); });

/* ------------------------------------------------------------------ *
 *  Map controls and start-up
 * ------------------------------------------------------------------ */
$('#zin').addEventListener('click', () => MapView.zoomBy(2));
$('#zout').addEventListener('click', () => MapView.zoomBy(0.5));
$('#zfit').addEventListener('click', () => MapView.refocus());
window.addEventListener('resize', () => MapView.resize());

async function boot() {
  renderSetup();
  MapView.init($('#map'));
  const status = $('#mapStatus'), next = $('#toPlayers');
  try {
    const feats = pickCountries(decodeTopo(await loadTopo()));
    MapView.build(feats);
    G.countries = MapView.list;
    status.className = 'status'; status.textContent = 'Map ready · ' + G.countries.length + ' countries';
    next.disabled = false;
  } catch (e) {
    status.className = 'status err';
    status.textContent = 'Could not load the map. Connect to the internet once, or add data/world.js (see README).';
  }
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* Triple-tap the title on the setup screen to see screen measurements (handy if the layout looks off). */
let titleTaps = 0, titleTimer = 0;
$('.brand h1').addEventListener('click', () => {
  titleTaps++; clearTimeout(titleTimer); titleTimer = setTimeout(() => { titleTaps = 0; }, 600);
  if (titleTaps < 3) return;
  titleTaps = 0;
  const old = $('#dbg'); if (old) { old.remove(); return; }
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px) 0';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe), vv = window.visualViewport;
  const r = $('#app').getBoundingClientRect();
  const lines = ['window ' + innerWidth + ' x ' + innerHeight, 'screen ' + screen.width + ' x ' + screen.height,
    'visualViewport ' + (vv ? Math.round(vv.width) + ' x ' + Math.round(vv.height) : 'n/a'),
    'safe area top ' + cs.paddingTop + ', bottom ' + cs.paddingBottom,
    'home screen app: ' + (navigator.standalone || matchMedia('(display-mode: standalone)').matches),
    'game area ' + Math.round(r.top) + ' to ' + Math.round(r.bottom)];
  probe.remove();
  const d = document.createElement('pre'); d.id = 'dbg'; d.textContent = lines.join('\n') + '\n(tap to close)';
  d.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:50;margin:0;padding:10px;border-radius:10px;background:rgba(0,0,0,.85);color:#fff;font:12px/1.4 monospace;white-space:pre-wrap';
  d.addEventListener('click', () => d.remove()); document.body.appendChild(d);
});

window.GeoDescribe = { decodeTopo, norm, pickCountries, MapView, G, CANON };
boot();
})();
