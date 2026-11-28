import * as THREE from './vendor/three.module.min.js';

const $ = s => document.querySelector(s);
const LANGS = window.TOSLA_LANGS;
const store = {
  get(k, d) { try { const v = localStorage.getItem('tosla:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tosla:' + k, JSON.stringify(v)); } catch (e) {} }
};
const settings = Object.assign({ sound: true, music: true, quality: 'high', name: '', target: 3 }, store.get('settings', {}));
const saveSettings = () => store.set('settings', settings);
const QS = new URLSearchParams(location.search);

/* ---------------- i18n ---------------- */
let lang = (() => {
  const q = QS.get('lang'); if (q && LANGS[q]) return q;
  const s = store.get('lang'); if (s && LANGS[s]) return s;
  for (const l of (navigator.languages || [navigator.language || 'en'])) { const b = String(l).toLowerCase().split('-')[0]; if (LANGS[b]) return b; }
  return 'en';
})();
function t(k, p) {
  let s = (LANGS[lang] && LANGS[lang][k]) || LANGS.en[k] || k;
  if (p) s = s.replace(/\{(\w+)\}/g, (m, x) => (p[x] == null ? m : p[x]));
  return s;
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------------- constants ---------------- */
const RC = 1.15, RINGS = 4, SQ3 = Math.sqrt(3), PR = 0.62, MAXP = 8, DT = 1 / 60;
const COLORS = ['#ff5d5d', '#4d8bff', '#ffc93c', '#4cd97b', '#b57bff', '#ff9a3c', '#2fd6d0', '#ff70b8'];
const KINDS = ['speed', 'heavy', 'mega'];
const KCOL = { speed: '#ffd23f', heavy: '#9fb3c8', mega: '#ff3d6e' };
const TILES = [];
const TMAP = new Map();
for (let q = -RINGS; q <= RINGS; q++) for (let r = Math.max(-RINGS, -q - RINGS); r <= Math.min(RINGS, -q + RINGS); r++) {
  const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(-q - r));
  TMAP.set(q + ',' + r, TILES.length);
  TILES.push({ q, r, x: RC * SQ3 * (q + r / 2), z: RC * 1.5 * r, ring });
}
const NT = TILES.length;
function tileIndex(x, z) {
  const qf = (SQ3 / 3 * x - z / 3) / RC, rf = (2 / 3 * z) / RC, sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf); const s = Math.round(sf);
  const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  const i = TMAP.get(q + ',' + r);
  return i === undefined ? -1 : i;
}
function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }

/* ---------------- simulation ---------------- */
function newWorld(roster, target, seed) {
  const W = { roster: roster.map(p => ({ id: p.id, name: p.name, color: p.color, kind: p.kind })), target, scores: {}, round: 0, phase: 'count', timer: 3,
    ps: [], ts: new Array(NT).fill(0), tt: new Array(NT).fill(0), pu: [], puId: 0, dropT: 0, puT: 0, el: 0, events: [], winner: null, champ: null, lastSec: 0,
    rand: rng(seed || (Math.random() * 1e9) | 0) };
  W.roster.forEach(p => { W.scores[p.id] = 0; });
  resetRound(W);
  return W;
}
function mkPlayer(info, i, n) {
  const a = (i / n) * Math.PI * 2 + Math.PI / 2, rad = RC * SQ3 * 2.55;
  return { id: info.id, x: Math.cos(a) * rad, z: Math.sin(a) * rad, y: 0, vx: 0, vz: 0, vy: 0, alive: true, fall: false, splash: false,
    dashT: 0, cd: 0, kT: 0, face: Math.atan2(-Math.cos(a), -Math.sin(a)), pw: null, pwT: 0, inp: { x: 0, z: 0, d: false }, latch: false, think: 0 };
}
function resetRound(W) {
  W.round++; W.ts.fill(0); W.tt.fill(0); W.pu = []; W.el = 0; W.dropT = 5.5; W.puT = 3.5; W.phase = 'count'; W.timer = 3; W.lastSec = 4; W.winner = null;
  W.ps = W.roster.map((p, i) => mkPlayer(p, i, W.roster.length));
  W.events.push({ e: 'round' });
}
function step(W, dt) {
  if (W.phase === 'count') {
    W.timer -= dt;
    const sec = Math.max(1, Math.ceil(W.timer));
    if (sec !== W.lastSec && W.timer > 0) { W.lastSec = sec; W.events.push({ e: 'beep', n: sec }); }
    if (W.timer <= 0) { W.phase = 'play'; W.events.push({ e: 'go' }); }
    movePlayers(W, dt, true);
    return;
  }
  if (W.phase === 'play' || W.phase === 'end') {
    W.el += dt;
    movePlayers(W, dt, false);
    collide(W);
    if (W.phase === 'play') { tilesStep(W, dt); puStep(W, dt); checkEnd(W); }
    else {
      for (let i = 0; i < NT; i++) if (W.ts[i] === 1) { W.tt[i] -= dt; if (W.tt[i] <= 0) W.ts[i] = 2; }
      W.timer -= dt;
      if (W.timer <= 0) { if (W.champ != null) { W.phase = 'match'; W.events.push({ e: 'champ', id: W.champ }); } else resetRound(W); }
    }
  }
}
function movePlayers(W, dt, frozenInput) {
  for (const p of W.ps) {
    if (!p.alive) continue;
    p.cd = Math.max(0, p.cd - dt); p.dashT = Math.max(0, p.dashT - dt); p.kT = Math.max(0, p.kT - dt);
    if (p.pw) { p.pwT -= dt; if (p.pwT <= 0) p.pw = null; }
    if (p.fall) {
      p.vy -= 30 * dt; p.y += p.vy * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.vx *= 0.985; p.vz *= 0.985;
      if (p.y < -3.0 && !p.splash) { p.splash = true; W.events.push({ e: 'splash', x: p.x, z: p.z }); }
      if (p.y < -8) p.alive = false;
      continue;
    }
    let ix = frozenInput ? 0 : p.inp.x, iz = frozenInput ? 0 : p.inp.z;
    const il = Math.hypot(ix, iz); if (il > 1) { ix /= il; iz /= il; }
    const fast = p.pw === 'speed', acc = fast ? 42 : 30, maxV = fast ? 9.6 : 6.6;
    p.vx += ix * acc * dt; p.vz += iz * acc * dt;
    const drag = p.dashT > 0 ? 1.2 : p.kT > 0 ? 2.0 : 6.0;
    const k = Math.min(1, drag * dt); p.vx -= p.vx * k; p.vz -= p.vz * k;
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > maxV && p.dashT <= 0 && p.kT <= 0) { const f = maxV / sp; p.vx *= f; p.vz *= f; }
    if (!frozenInput && p.inp.d && !p.latch && p.cd <= 0) {
      let dx = ix, dz = iz;
      if (Math.hypot(dx, dz) < 0.2) { dx = Math.sin(p.face); dz = Math.cos(p.face); }
      const dl = Math.hypot(dx, dz) || 1;
      p.vx += (dx / dl) * 14.5; p.vz += (dz / dl) * 14.5; p.dashT = 0.24; p.cd = 0.95;
      W.events.push({ e: 'dash', id: p.id });
    }
    p.latch = p.inp.d;
    p.x += p.vx * dt; p.z += p.vz * dt;
    if (Math.hypot(p.vx, p.vz) > 0.7) p.face = Math.atan2(p.vx, p.vz);
    const ti = tileIndex(p.x, p.z);
    if (ti < 0 || W.ts[ti] === 2) { p.fall = true; p.vy = 1.5; W.events.push({ e: 'fall', id: p.id }); }
  }
}
function collide(W) {
  const ps = W.ps;
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j];
    if (!a.alive || !b.alive || a.fall || b.fall) continue;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
    const ra = a.pw === 'heavy' ? PR * 1.3 : PR, rb = b.pw === 'heavy' ? PR * 1.3 : PR;
    if (d >= ra + rb || d < 1e-5) continue;
    const nx = dx / d, nz = dz / d, ma = a.pw === 'heavy' ? 2.6 : 1, mb = b.pw === 'heavy' ? 2.6 : 1, ov = ra + rb - d;
    a.x -= nx * ov * mb / (ma + mb); a.z -= nz * ov * mb / (ma + mb); b.x += nx * ov * ma / (ma + mb); b.z += nz * ov * ma / (ma + mb);
    const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    if (rv < 0) {
      const jj = -(1.6) * rv / (1 / ma + 1 / mb);
      a.vx -= jj / ma * nx; a.vz -= jj / ma * nz; b.vx += jj / mb * nx; b.vz += jj / mb * nz;
      a.kT = Math.max(a.kT, 0.15); b.kT = Math.max(b.kT, 0.15);
    }
    let big = 0;
    const hit = (att, vic, s) => {
      if (att.dashT <= 0) return;
      const pow = (att.pw === 'mega' ? 18 : 10.5) / (vic.pw === 'heavy' ? 2.4 : 1);
      vic.vx += s * nx * pow; vic.vz += s * nz * pow; vic.kT = 0.5; att.dashT = Math.min(att.dashT, 0.04);
      big = Math.max(big, pow);
    };
    hit(a, b, 1); hit(b, a, -1);
    if (big || rv < -3) W.events.push({ e: 'bump', x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, s: big || -rv * 0.6 });
  }
}
function tilesStep(W, dt) {
  for (let i = 0; i < NT; i++) if (W.ts[i] === 1) { W.tt[i] -= dt; if (W.tt[i] <= 0) { W.ts[i] = 2; W.events.push({ e: 'drop', i }); } }
  W.dropT -= dt;
  if (W.dropT <= 0) {
    W.dropT = Math.max(0.42, 1.35 - W.el * 0.025);
    const solid = []; let tot = 0;
    for (let i = 0; i < NT; i++) if (W.ts[i] === 0) { const w = Math.pow(TILES[i].ring + 1, 3); solid.push([i, w]); tot += w; }
    if (solid.length > 7) {
      let x = W.rand() * tot, pick = solid[0][0];
      for (const [i, w] of solid) { x -= w; if (x <= 0) { pick = i; break; } }
      W.ts[pick] = 1; W.tt[pick] = 1.1; W.events.push({ e: 'shake', i: pick });
    }
  }
}
function puStep(W, dt) {
  W.puT -= dt;
  if (W.puT <= 0) {
    W.puT = 6 + W.rand() * 3;
    if (W.pu.length < 2) {
      const c = []; for (let i = 0; i < NT; i++) if (W.ts[i] === 0 && TILES[i].ring <= 2) c.push(i);
      if (c.length) { const tI = c[Math.floor(W.rand() * c.length)]; W.pu.push({ id: ++W.puId, x: TILES[tI].x, z: TILES[tI].z, k: KINDS[Math.floor(W.rand() * 3)] }); }
    }
  }
  W.pu = W.pu.filter(u => {
    const ti = tileIndex(u.x, u.z); if (ti < 0 || W.ts[ti] === 2) return false;
    for (const p of W.ps) if (p.alive && !p.fall && Math.hypot(p.x - u.x, p.z - u.z) < 0.95) { p.pw = u.k; p.pwT = 7; W.events.push({ e: 'pick', id: p.id, k: u.k }); return false; }
    return true;
  });
}
function checkEnd(W) {
  const alive = W.ps.filter(p => p.alive && !p.fall);
  if (alive.length > 1 || (W.ps.length < 2 && alive.length > 0)) return;
  W.phase = 'end'; W.timer = 3.2; W.winner = alive.length === 1 ? alive[0].id : null;
  if (W.winner != null) { W.scores[W.winner] = (W.scores[W.winner] || 0) + 1; if (W.scores[W.winner] >= W.target) W.champ = W.winner; }
  W.events.push({ e: 'win', id: W.winner });
}
function botThink(W, p, dt) {
  p.think -= dt; if (p.think > 0 || !p.alive || p.fall) return;
  p.think = 0.07 + W.rand() * 0.07;
  let tx = 0, tz = 0, dash = false;
  const la = tileIndex(p.x + p.vx * 0.32, p.z + p.vz * 0.32), here = tileIndex(p.x, p.z);
  const danger = la < 0 || W.ts[la] !== 0 || here < 0 || W.ts[here] === 1;
  if (danger) {
    let best = null, bd = 1e9;
    for (let i = 0; i < NT; i++) if (W.ts[i] === 0) { const d = Math.hypot(TILES[i].x - p.x, TILES[i].z - p.z) + TILES[i].ring * 0.9; if (d < bd) { bd = d; best = TILES[i]; } }
    if (best) { tx = best.x - p.x; tz = best.z - p.z; }
  } else {
    let tgt = null, td = 1e9;
    for (const o of W.ps) if (o !== p && o.alive && !o.fall) { const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < td) { td = d; tgt = o; } }
    const pu = !p.pw && W.pu.find(u => Math.hypot(u.x - p.x, u.z - p.z) < 5);
    if (pu && W.rand() < 0.8) { tx = pu.x - p.x; tz = pu.z - p.z; }
    else if (tgt) {
      tx = tgt.x + tgt.vx * 0.2 - p.x; tz = tgt.z + tgt.vz * 0.2 - p.z;
      if (td < 2.4 && p.cd <= 0 && W.rand() < 0.55) dash = true;
      const myRing = TILES[here] ? TILES[here].ring : 5;
      if (myRing >= 3 && W.rand() < 0.5) { tx = -p.x * 0.6 + tx * 0.4; tz = -p.z * 0.6 + tz * 0.4; }
    }
  }
  const l = Math.hypot(tx, tz) || 1;
  const jit = (W.rand() - 0.5) * 0.3;
  p.inp.x = tx / l + jit; p.inp.z = tz / l - jit; p.inp.d = dash;
}

/* ---------------- audio ---------------- */
let AC = null, noiseBuf = null, master = null, musicGain = null, musicTimer = 0;
function audio() {
  if (!AC) {
    try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
    master = AC.createGain(); master.gain.value = 0.9; master.connect(AC.destination);
    musicGain = AC.createGain(); musicGain.gain.value = settings.music ? 0.22 : 0; musicGain.connect(master);
    noiseBuf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function tone(f, d, type, vol, when, f2, dest) {
  const a = audio(); if (!a || (!settings.sound && !dest)) return;
  const t0 = a.currentTime + (when || 0), o = a.createOscillator(), g = a.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.2, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  o.connect(g); g.connect(dest || master); o.start(t0); o.stop(t0 + d + 0.05);
}
function noise(d, vol, f1, f2, when, q) {
  const a = audio(); if (!a || !settings.sound) return;
  const t0 = a.currentTime + (when || 0), s = a.createBufferSource(), fl = a.createBiquadFilter(), g = a.createGain();
  s.buffer = noiseBuf; fl.type = 'bandpass'; fl.Q.value = q || 1.2; fl.frequency.setValueAtTime(f1, t0); fl.frequency.exponentialRampToValueAtTime(f2, t0 + d);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
  s.connect(fl); fl.connect(g); g.connect(master); s.start(t0); s.stop(t0 + d + 0.05);
}
const sfx = {
  bump(s) { const v = Math.min(0.5, 0.12 + s * 0.02); tone(140, 0.16, 'sine', v, 0, 60); noise(0.12, v * 0.7, 900, 300); },
  dash() { noise(0.22, 0.18, 600, 2400, 0, 0.8); },
  splash() { noise(0.6, 0.35, 1800, 200, 0, 0.7); tone(300, 0.25, 'sine', 0.08, 0.05, 120); },
  beep(n) { tone(n ? 660 : 990, n ? 0.12 : 0.35, 'square', 0.08); },
  win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.14, i * 0.09)); },
  champ() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.25, 'square', 0.06, i * 0.11)); },
  pick() { [880, 1175, 1568].forEach((f, i) => tone(f, 0.12, 'sine', 0.1, i * 0.05)); },
  shake() { tone(70, 0.3, 'sawtooth', 0.025, 0, 50); },
  click() { tone(520, 0.05, 'triangle', 0.06); }
};
const BASS = [0, 0, 7, 0, 5, 5, 3, 5], ROOT = 110;
let musicStep = 0, musicNext = 0;
function musicTick() {
  if (!AC || !settings.music) return;
  const spb = 60 / 118 / 2;
  if (musicNext < AC.currentTime) musicNext = AC.currentTime + 0.05;
  while (musicNext < AC.currentTime + 0.2) {
    const s = musicStep % 16, w = musicNext - AC.currentTime;
    if (s % 2 === 0) tone(ROOT * Math.pow(2, BASS[(s / 2) % 8] / 12), spb * 1.6, 'triangle', 0.5, w, null, musicGain);
    if (s % 4 === 2) tone(ROOT * 4 * Math.pow(2, [0, 4, 7, 12][(musicStep >> 2) % 4] / 12), spb * 0.9, 'sine', 0.16, w, null, musicGain);
    if (s % 2 === 1) { const a = AC, src = a.createBufferSource(), g = a.createGain(), hp = a.createBiquadFilter(); src.buffer = noiseBuf; hp.type = 'highpass'; hp.frequency.value = 7000; g.gain.setValueAtTime(0.12, a.currentTime + w); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + w + 0.05); src.connect(hp); hp.connect(g); g.connect(musicGain); src.start(a.currentTime + w); src.stop(a.currentTime + w + 0.06); }
    musicStep++; musicNext += spb;
  }
}

/* ---------------- renderer ---------------- */
const canvas = $('#view');
let renderer = null, scene, camera, sun, water, waterBase, tileMeshes = [], tileTop = [], charObjs = new Map(), puObjs = new Map(), particles = [], clouds = [];
const camPos = new THREE.Vector3(0, 18, 13), camLook = new THREE.Vector3(0, 0, 1.0);
let shake = 0;
function initRenderer() {
  const hq = settings.quality === 'high';
  renderer = new THREE.WebGLRenderer({ canvas, antialias: hq, powerPreference: 'high-performance', preserveDrawingBuffer: QS.has('shots') });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, hq ? 2 : 1));
  renderer.shadowMap.enabled = hq; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#8fd3ff');
  scene.fog = new THREE.Fog('#8fd3ff', 34, 80);
  camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight('#e4f4ff', '#3a6b8f', 1.15));
  sun = new THREE.DirectionalLight('#fff4e0', 1.9);
  sun.position.set(9, 22, 7); sun.castShadow = hq;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
  sun.shadow.bias = -0.0006;
  scene.add(sun);
  const wg = new THREE.PlaneGeometry(180, 180, 70, 70); wg.rotateX(-Math.PI / 2);
  waterBase = Float32Array.from(wg.attributes.position.array);
  water = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: '#2ea3e8', roughness: 0.3, metalness: 0.05, flatShading: true }));
  water.position.y = -3.3; water.receiveShadow = hq; scene.add(water);
  const cm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true });
  for (let i = 0; i < 7; i++) {
    const g = new THREE.Group();
    for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 + Math.random() * 1.2, 0), cm); m.position.set(k * 1.8 - 2.7, Math.random() * 0.8, Math.random() * 1.2); g.add(m); }
    const a = (i / 7) * Math.PI * 2; g.position.set(Math.cos(a) * 40, 6 + Math.random() * 6, Math.sin(a) * 40 - 10); g.userData.sp = 0.3 + Math.random() * 0.4;
    scene.add(g); clouds.push(g);
  }
  const side = new THREE.MeshStandardMaterial({ color: '#c98f5a', roughness: 0.9, flatShading: true });
  const bottom = new THREE.MeshStandardMaterial({ color: '#7a4b2a', roughness: 1 });
  const tg = new THREE.CylinderGeometry(RC * 0.965, RC * 0.8, 1.5, 6, 1);
  TILES.forEach((tl, i) => {
    const top = new THREE.MeshStandardMaterial({ color: tl.ring % 2 ? '#86dc5e' : '#a3e86f', roughness: 0.8, flatShading: true });
    const m = new THREE.Mesh(tg, [side, top, bottom]);
    m.position.set(tl.x, -0.75, tl.z); m.castShadow = hq; m.receiveShadow = hq;
    scene.add(m); tileMeshes[i] = m; tileTop[i] = top; m.userData.base = top.color.clone();
  });
  resize();
}
function resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
function nameTex(name, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d'); g.font = '900 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const w = Math.min(240, g.measureText(name).width + 28);
  g.fillStyle = 'rgba(20,20,40,.55)'; g.beginPath(); g.roundRect(128 - w / 2, 8, w, 48, 24); g.fill();
  g.fillStyle = '#fff'; g.fillText(name, 128, 33, 220);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
}
function makeChar(info) {
  const g = new THREE.Group();
  const col = new THREE.Color(info.color);
  const body = new THREE.Mesh(new THREE.SphereGeometry(PR, 28, 20), new THREE.MeshStandardMaterial({ color: col, roughness: 0.42 }));
  body.position.y = PR; body.castShadow = renderer.shadowMap.enabled; g.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(PR * 0.72, 20, 14), new THREE.MeshStandardMaterial({ color: col.clone().lerp(new THREE.Color('#ffffff'), 0.45), roughness: 0.5 }));
  belly.position.set(0, -0.08, PR * 0.36); belly.scale.set(1, 0.9, 0.6); body.add(belly);
  const ew = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.2 }), eb = new THREE.MeshStandardMaterial({ color: '#1a1a2e', roughness: 0.2 });
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), ew); e.position.set(0.19 * s, 0.17, PR * 0.8); body.add(e);
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), eb); p.position.set(0, 0, 0.11); e.add(p);
  }
  const feet = [];
  const fm = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.55), roughness: 0.6 });
  for (const s of [-1, 1]) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), fm); f.scale.set(1, 0.6, 1.3); f.position.set(0.24 * s, 0.07, 0.05); f.castShadow = renderer.shadowMap.enabled; g.add(f); feet.push(f); }
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.22, 5, 1, true), new THREE.MeshStandardMaterial({ color: '#ffcc33', metalness: 0.6, roughness: 0.3, side: THREE.DoubleSide }));
  crown.position.set(0, PR * 2.05, 0); crown.visible = false; g.add(crown);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.07, 8, 32), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.06; ring.visible = false; g.add(ring);
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTex(info.name, info.color), depthTest: false, transparent: true }));
  label.scale.set(2.2, 0.55, 1); label.position.y = 1.95; label.renderOrder = 10; g.add(label);
  scene.add(g);
  return { g, body, feet, crown, ring, label, name: info.name, dx: 0, dz: 0, dy: 0, face: 0, phase: Math.random() * 6, squash: 0 };
}
function spawnParticles(kind, x, y, z, n, color) {
  if (performance.now() - lastRaf > 1000) return;
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(kind === 'confetti' ? new THREE.BoxGeometry(0.16, 0.04, 0.1) : new THREE.SphereGeometry(kind === 'splash' ? 0.16 : 0.12, 6, 5),
      new THREE.MeshStandardMaterial({ color: color || (kind === 'splash' ? '#e8f8ff' : '#ffffff'), roughness: 0.6, transparent: true }));
    m.position.set(x, y, z);
    const a = Math.random() * Math.PI * 2, s = kind === 'splash' ? 2 + Math.random() * 3 : kind === 'confetti' ? 1 + Math.random() * 4 : 2 + Math.random() * 4;
    particles.push({ m, vx: Math.cos(a) * s, vy: kind === 'splash' ? 5 + Math.random() * 5 : kind === 'confetti' ? 6 + Math.random() * 8 : 1 + Math.random() * 2.5, vz: Math.sin(a) * s, life: kind === 'confetti' ? 3 : 0.9, age: 0, spin: Math.random() * 10 });
    scene.add(m);
  }
}
let dropClock = new Array(NT).fill(-1);
function renderWorld(W, dt, rt) {
  if (!renderer || !W) return;
  const wp = water.geometry.attributes.position;
  for (let i = 0; i < wp.count; i++) { const x = waterBase[i * 3], z = waterBase[i * 3 + 2]; wp.array[i * 3 + 1] = Math.sin(x * 0.25 + rt * 1.3) * 0.22 + Math.cos(z * 0.3 + rt * 1.1) * 0.18; }
  wp.needsUpdate = true; water.geometry.computeVertexNormals();
  clouds.forEach(c => { c.position.x += c.userData.sp * dt; if (c.position.x > 60) c.position.x = -60; });
  for (let i = 0; i < NT; i++) {
    const m = tileMeshes[i], st = W.ts[i];
    if (st === 0) { if (dropClock[i] !== -1 || m.position.y !== -0.75) { dropClock[i] = -1; m.position.set(TILES[i].x, -0.75, TILES[i].z); m.rotation.set(0, 0, 0); m.visible = true; tileTop[i].color.copy(m.userData.base); } }
    else if (st === 1) { m.visible = true; m.position.set(TILES[i].x + (Math.random() - 0.5) * 0.08, -0.75 + (Math.random() - 0.5) * 0.06, TILES[i].z + (Math.random() - 0.5) * 0.08); tileTop[i].color.copy(m.userData.base).lerp(new THREE.Color('#ff8a5c'), 0.5 + 0.3 * Math.sin(rt * 30)); }
    else { if (dropClock[i] === -1) dropClock[i] = rt; const e = rt - dropClock[i]; m.position.y = -0.75 - 9 * e * e; m.rotation.x = e * 0.6; m.rotation.z = e * 0.4; m.visible = m.position.y > -14; }
  }
  const lead = Math.max(...Object.values(W.scores || { 0: 0 }));
  const seen = new Set();
  for (const p of W.ps) {
    const info = W.roster.find(r => r.id === p.id); if (!info) continue;
    seen.add(p.id);
    let o = charObjs.get(p.id);
    if (!o || o.name !== info.name) { if (o) scene.remove(o.g); o = makeChar(info); charObjs.set(p.id, o); o.dx = p.x; o.dz = p.z; o.dy = p.y; o.face = p.face; }
    const sm = rt - (p._t || rt) > 0.5 ? 1 : Math.min(1, dt * (App.mode === 'client' ? 14 : 60));
    o.dx += (p.x - o.dx) * sm; o.dz += (p.z - o.dz) * sm; o.dy += (p.y - o.dy) * sm;
    let df = p.face - o.face; while (df > Math.PI) df -= Math.PI * 2; while (df < -Math.PI) df += Math.PI * 2; o.face += df * Math.min(1, dt * 12);
    o.g.visible = p.alive || p.y > -8;
    o.g.position.set(o.dx, o.dy, o.dz); o.g.rotation.y = o.face;
    const sp = Math.hypot(p.vx || 0, p.vz || 0);
    o.phase += dt * (4 + sp * 1.6);
    const dashing = p.dashT > 0;
    o.squash += ((dashing ? 1 : 0) - o.squash) * Math.min(1, dt * 18);
    const hv = p.pw === 'heavy' ? 1.3 : 1;
    o.body.scale.set(hv * (1 - o.squash * 0.15), hv * (0.94 + Math.sin(o.phase * 2) * 0.03 * Math.min(1, sp) - o.squash * 0.1), hv * (1 + o.squash * 0.35));
    o.body.position.y = PR * hv + Math.abs(Math.sin(o.phase)) * 0.08 * Math.min(1, sp / 3);
    o.body.rotation.z = Math.sin(o.phase) * 0.08 * Math.min(1, sp / 3);
    o.feet[0].position.z = 0.05 + Math.sin(o.phase) * 0.16 * Math.min(1, sp / 2); o.feet[1].position.z = 0.05 - Math.sin(o.phase) * 0.16 * Math.min(1, sp / 2);
    if (p.fall) { o.g.rotation.x += dt * 6; } else o.g.rotation.x = 0;
    o.ring.visible = !!p.pw && !p.fall; if (p.pw) { o.ring.material.color.set(KCOL[p.pw]); o.ring.scale.setScalar(1 + Math.sin(rt * 8) * 0.06); }
    o.crown.visible = lead > 0 && (W.scores[p.id] || 0) === lead && p.alive; o.crown.rotation.y += dt;
    o.label.visible = App.labels && p.alive && !p.fall;
  }
  for (const [id, o] of charObjs) if (!seen.has(id)) { scene.remove(o.g); charObjs.delete(id); }
  const pseen = new Set();
  for (const u of W.pu) {
    pseen.add(u.id);
    let m = puObjs.get(u.id);
    if (!m) { m = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), new THREE.MeshStandardMaterial({ color: KCOL[u.k], emissive: KCOL[u.k], emissiveIntensity: 0.35, roughness: 0.2, metalness: 0.3, flatShading: true })); m.castShadow = renderer.shadowMap.enabled; scene.add(m); puObjs.set(u.id, m); }
    m.position.set(u.x, 0.75 + Math.sin(rt * 3 + u.id) * 0.15, u.z); m.rotation.y = rt * 2;
  }
  for (const [id, m] of puObjs) if (!pseen.has(id)) { scene.remove(m); puObjs.delete(id); }
  particles = particles.filter(p => {
    p.age += dt; if (p.age > p.life) { scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); return false; }
    p.vy -= 18 * dt * (p.life > 2 ? 0.35 : 1); p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
    p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * dt; p.m.material.opacity = Math.max(0, 1 - p.age / p.life);
    return true;
  });
  let cx = 0, cz = 0, n = 0;
  for (const p of W.ps) if (p.alive && !p.fall) { cx += p.x; cz += p.z; n++; }
  if (n) { cx /= n; cz /= n; }
  const asp = camera.aspect, port = asp < 1, dist = asp < 1.3 ? Math.min(2.4, (port ? 1.1 : 1.25) / Math.max(0.45, asp)) : 1;
  const tgt = new THREE.Vector3(cx * 0.2 - (App.mode === 'attract' && asp > 1.3 && App.screen === 'menu' ? 6.5 : 0), 0, cz * 0.2 + 1.0);
  camLook.lerp(tgt, Math.min(1, dt * 2));
  camPos.lerp(new THREE.Vector3(camLook.x, (port ? 20 : 18) * dist, camLook.z + (port ? 8 : 12) * dist), Math.min(1, dt * 2));
  shake = Math.max(0, shake - dt * 2.5);
  camera.position.set(camPos.x + (Math.random() - 0.5) * shake, camPos.y + (Math.random() - 0.5) * shake, camPos.z);
  camera.lookAt(camLook);
  renderer.render(scene, camera);
}
function fx(ev, W) {
  for (const e of ev) {
    if (e.e === 'bump') { sfx.bump(e.s); spawnParticles('dust', e.x, 0.6, e.z, Math.min(14, 4 + e.s | 0)); shake = Math.min(0.6, shake + e.s * 0.03); }
    else if (e.e === 'dash') sfx.dash();
    else if (e.e === 'splash') { sfx.splash(); spawnParticles('splash', e.x, -3.1, e.z, 16); }
    else if (e.e === 'beep') { sfx.beep(e.n); bigText(String(e.n)); }
    else if (e.e === 'go') { sfx.beep(0); bigText(t('go'), 900); }
    else if (e.e === 'pick') { sfx.pick(); if (isMine(e.id)) toast(t({ speed: 'pSpeed', heavy: 'pHeavy', mega: 'pMega' }[e.k]), 1200); }
    else if (e.e === 'shake') { if (Math.random() < 0.35) sfx.shake(); }
    else if (e.e === 'win') { const r = W.roster.find(x => x.id === e.id); sfx.win(); bigText(r ? t('wins', { name: r.name }) : t('draw'), 2800); hud(); }
    else if (e.e === 'champ') { const r = W.roster.find(x => x.id === e.id); sfx.champ(); for (let i = 0; i < 5; i++) spawnParticles('confetti', (Math.random() - 0.5) * 10, 2, (Math.random() - 0.5) * 6, 14, COLORS[i]); showChamp(r); }
    else if (e.e === 'round') { hud(); bigText(t('round', { n: W.round }), 1000); }
  }
}

/* ---------------- input ---------------- */
const keys = new Set();
window.addEventListener('keydown', e => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
  keys.add(e.code);
  if (App.screen === 'game' && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape') { if (App.screen === 'game') pauseMenu(); else if (App.screen === 'pause') resumeGame(); }
  if (e.code === 'F11' && window.toslaDesktop) { e.preventDefault(); window.toslaDesktop.toggleFullscreen(); }
});
window.addEventListener('keyup', e => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());
const touchIn = { x: 0, z: 0, d: false, used: false };
(() => {
  const stick = $('#stick'), knob = $('#knob'); let sid = null, cx = 0, cy = 0;
  stick.addEventListener('pointerdown', e => { sid = e.pointerId; const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; stick.setPointerCapture(sid); mv(e); });
  const mv = e => { if (e.pointerId !== sid) return; let dx = e.clientX - cx, dy = e.clientY - cy; const l = Math.hypot(dx, dy), m = 55; if (l > m) { dx *= m / l; dy *= m / l; } knob.style.transform = `translate(${dx}px,${dy}px)`; touchIn.x = dx / m; touchIn.z = dy / m; };
  stick.addEventListener('pointermove', mv);
  const up = e => { if (e.pointerId !== sid) return; sid = null; knob.style.transform = ''; touchIn.x = touchIn.z = 0; };
  stick.addEventListener('pointerup', up); stick.addEventListener('pointercancel', up);
  const db = $('#dashBtn');
  db.addEventListener('pointerdown', e => { e.preventDefault(); touchIn.d = true; });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => db.addEventListener(n, () => { touchIn.d = false; }));
  window.addEventListener('touchstart', () => { if (!touchIn.used) { touchIn.used = true; if (App.screen === 'game') $('#touch').hidden = false; } }, { passive: true });
})();
function padState(i) {
  const gp = (navigator.getGamepads ? navigator.getGamepads() : [])[i];
  if (!gp || !gp.connected) return null;
  let x = gp.axes[0] || 0, z = gp.axes[1] || 0;
  if (Math.hypot(x, z) < 0.22) { x = 0; z = 0; }
  const b = k => gp.buttons[k] && gp.buttons[k].pressed;
  if (b(14)) x = -1; if (b(15)) x = 1; if (b(12)) z = -1; if (b(13)) z = 1;
  return { x, z, d: b(0) || b(1) || b(2) || b(5) || b(7), start: b(9) };
}
function readDev(dev, merge) {
  const k = c => keys.has(c);
  if (dev === 'k1' || dev === 'k2') {
    let x = 0, z = 0, d = false;
    const sets = [];
    if (dev === 'k1') sets.push(['KeyA', 'KeyD', 'KeyW', 'KeyS', ['Space', 'KeyF']]);
    if (dev === 'k2' || merge.k2) sets.push(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ['Enter', 'NumpadEnter', 'Numpad0', 'ShiftRight', 'ControlRight']]);
    for (const [l, r, u, dn, ds] of sets) { if (k(l)) x -= 1; if (k(r)) x += 1; if (k(u)) z -= 1; if (k(dn)) z += 1; if (ds.some(k)) d = true; }
    if (dev === 'k1') {
      if (touchIn.used) { x += touchIn.x; z += touchIn.z; d = d || touchIn.d; }
      for (const pi of merge.pads) { const ps = padState(pi); if (ps) { x += ps.x; z += ps.z; d = d || ps.d; } }
    }
    return { x, z, d };
  }
  if (dev && dev[0] === 'p') { const ps = padState(+dev.slice(1)); return ps ? { x: ps.x, z: ps.z, d: ps.d } : { x: 0, z: 0, d: false }; }
  return { x: 0, z: 0, d: false };
}
function localInputs() {
  const locals = App.roster.filter(p => p.kind === 'local' && App.myIds.includes(p.id));
  const usedPads = new Set(locals.filter(p => p.dev && p.dev[0] === 'p').map(p => +p.dev.slice(1)));
  const freePads = [0, 1, 2, 3].filter(i => !usedPads.has(i));
  const merge = { k2: !locals.some(p => p.dev === 'k2'), pads: freePads };
  const out = {};
  for (const p of locals) out[p.id] = readDev(p.dev, merge);
  return out;
}
let padPrev = [false, false, false, false];
function pollLobbyPads() {
  for (let i = 1; i < 4; i++) {
    const ps = padState(i), a = ps && ps.d;
    if (a && !padPrev[i] && (App.screen === 'lobby') && (App.mode === 'local' || App.mode === 'host')) {
      if (!App.roster.some(p => p.dev === 'p' + i) && App.roster.length < MAXP) { addLocal('p' + i); }
    }
    padPrev[i] = !!a;
  }
}

/* ---------------- app state ---------------- */
const App = { screen: 'menu', mode: 'attract', roster: [], myIds: [], W: null, net: null, conns: new Map(), code: '', nextId: 1, labels: true, remoteIn: {}, sendT: 0, frozen: false };
const freeColor = () => COLORS.find(c => !App.roster.some(p => p.color === c)) || COLORS[App.roster.length % 8];
function myName() { return (settings.name || '').trim().slice(0, 14) || t('player', { n: 1 }); }
function addLocal(dev) {
  const n = App.roster.filter(p => p.kind === 'local').length + 1;
  const id = App.nextId++;
  App.roster.push({ id, name: n === 1 ? myName() : t('player', { n }), color: freeColor(), kind: 'local', dev });
  App.myIds.push(id);
  sfx.click(); syncLobby();
}
function addBot() {
  if (App.roster.length >= MAXP) return;
  const n = App.roster.filter(p => p.kind === 'bot').length + 1;
  App.roster.push({ id: App.nextId++, name: t('bot') + ' ' + n, color: freeColor(), kind: 'bot' });
  sfx.click(); syncLobby();
}
function removeP(id) {
  const p = App.roster.find(x => x.id === id); if (!p) return;
  if (p.kind === 'remote' && p.conn) { p.conn.send({ t: 'kick' }); p.conn.close(); }
  App.roster = App.roster.filter(x => x.id !== id); App.myIds = App.myIds.filter(x => x !== id);
  syncLobby();
}
function syncLobby() {
  if (App.mode === 'host') broadcast({ t: 'lobby', roster: rosterPublic(), target: settings.target, code: App.code });
  if (App.screen === 'lobby') lobbyScreen();
}
const rosterPublic = () => App.roster.map(p => ({ id: p.id, name: p.name, color: p.color, kind: p.kind === 'remote' ? 'net' : p.kind }));
function broadcast(m) { for (const c of App.conns.values()) c.send(m); }
const isMine = id => App.myIds.includes(id);

function startAttract() {
  App.mode = 'attract'; App.labels = false;
  const r = COLORS.slice(0, 5).map((c, i) => ({ id: 1000 + i, name: 'Bot', color: c, kind: 'bot' }));
  App.attractRoster = r;
  App.W = newWorld(r, 99, 7);
  App.W.phase = 'play'; App.W.timer = 0;
}
function startMatch() {
  if (App.roster.length < 2) return;
  App.labels = true;
  App.W = newWorld(App.roster, settings.target);
  App.remoteIn = {};
  if (App.mode === 'host') broadcast({ t: 'start' });
  showGameUI();
}

/* ---------------- networking ---------------- */
function genCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
async function loadPeer() {
  if (window.Peer) return;
  await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/peerjs.min.js'; s.onload = res; s.onerror = () => rej(new Error('peerjs')); document.head.appendChild(s); });
}
function wrapConn(c) {
  const conn = { id: c.peer, onmsg: null, onclose: null, send(m) { try { if (c.open) c.send(m); } catch (e) {} }, close() { try { c.close(); } catch (e) {} } };
  c.on('data', d => conn.onmsg && conn.onmsg(d));
  const cl = () => { if (conn.onclose) { const f = conn.onclose; conn.onclose = null; f(); } };
  c.on('close', cl); c.on('error', cl);
  return conn;
}
const NET = QS.get('net') === 'bc' ? {
  async host(code, cb) {
    const ch = new BroadcastChannel('tosla-' + code), conns = new Map();
    ch.onmessage = e => {
      const m = e.data; if (m.to !== 'host') return;
      let c = conns.get(m.from);
      if (m.type === 'open') { c = { id: m.from, onmsg: null, onclose: null, send: d => ch.postMessage({ to: m.from, from: 'host', type: 'data', d }), close: () => ch.postMessage({ to: m.from, from: 'host', type: 'close' }) }; conns.set(m.from, c); ch.postMessage({ to: m.from, from: 'host', type: 'opened' }); cb.conn(c); }
      else if (m.type === 'data' && c && c.onmsg) c.onmsg(m.d);
      else if (m.type === 'close' && c) { conns.delete(m.from); c.onclose && c.onclose(); }
    };
    setTimeout(() => cb.ready(), 20);
    return { close() { for (const id of conns.keys()) ch.postMessage({ to: id, from: 'host', type: 'close' }); ch.close(); } };
  },
  async join(code, cb) {
    const id = 'c' + Math.random().toString(36).slice(2), ch = new BroadcastChannel('tosla-' + code);
    const conn = { id: 'host', onmsg: null, onclose: null, send: d => ch.postMessage({ to: 'host', from: id, type: 'data', d }), close: () => ch.postMessage({ to: 'host', from: id, type: 'close' }) };
    const to = setTimeout(() => cb.error('peer-unavailable'), 2500);
    ch.onmessage = e => { const m = e.data; if (m.to !== id) return; if (m.type === 'opened') { clearTimeout(to); cb.open(conn); } else if (m.type === 'data' && conn.onmsg) conn.onmsg(m.d); else if (m.type === 'close' && conn.onclose) conn.onclose(); };
    ch.postMessage({ to: 'host', from: id, type: 'open' });
    return { close() { conn.close(); ch.close(); } };
  }
} : {
  async host(code, cb) {
    await loadPeer();
    const peer = new window.Peer('tosla-game-' + code.toLowerCase(), { debug: 0 });
    peer.on('open', () => cb.ready());
    peer.on('error', e => cb.error(e.type));
    peer.on('connection', c => { const conn = wrapConn(c); c.on('open', () => cb.conn(conn)); });
    return { close() { try { peer.destroy(); } catch (e) {} } };
  },
  async join(code, cb) {
    await loadPeer();
    const peer = new window.Peer({ debug: 0 });
    let opened = false;
    const to = setTimeout(() => { if (!opened) cb.error('timeout'); }, 15000);
    peer.on('error', e => { clearTimeout(to); cb.error(e.type); });
    peer.on('open', () => { const c = peer.connect('tosla-game-' + code.toLowerCase(), { reliable: true }); const conn = wrapConn(c); c.on('open', () => { opened = true; clearTimeout(to); cb.open(conn); }); });
    return { close() { try { peer.destroy(); } catch (e) {} } };
  }
};
async function hostRoom(retry) {
  leaveNet();
  App.mode = 'host'; App.code = genCode(); App.roster = []; App.myIds = []; App.nextId = 1; App.conns = new Map();
  addLocal('k1');
  App.screen = 'connecting'; connectingScreen();
  try {
    App.net = await NET.host(App.code, {
      ready: () => { App.screen = 'lobby'; lobbyScreen(); },
      error: type => { if (type === 'unavailable-id' && !retry) hostRoom(true); else { leaveNet(); onlineScreen(t('netErr')); } },
      conn: conn => {
        conn.onmsg = m => hostMsg(conn, m);
        conn.onclose = () => {
          App.conns.delete(conn.id);
          const p = App.roster.find(x => x.conn === conn);
          if (p) {
            App.roster = App.roster.filter(x => x !== p);
            if (App.W) { App.W.roster = App.W.roster.filter(r => r.id !== p.id); const sp = App.W.ps.find(s => s.id === p.id); if (sp) { sp.alive = false; sp.fall = true; } App.W.ps = App.W.ps.filter(s => s.id !== p.id); }
            toast(t('left', { name: p.name }), 2500); syncLobby(); hud();
          }
        };
      }
    });
  } catch (e) { leaveNet(); onlineScreen(t('netErr')); }
}
function hostMsg(conn, m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'hello') {
    if (App.roster.length >= MAXP) { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 200); return; }
    const id = App.nextId++;
    const name = String(m.name || '').trim().slice(0, 14) || t('player', { n: App.roster.length + 1 });
    App.roster.push({ id, name, color: freeColor(), kind: 'remote', conn });
    App.conns.set(conn.id, conn);
    conn.send({ t: 'welcome', id, code: App.code });
    if (App.W && App.screen !== 'lobby') { App.W.roster.push({ id, name, color: App.roster[App.roster.length - 1].color, kind: 'remote' }); App.W.scores[id] = 0; conn.send({ t: 'start' }); }
    syncLobby(); hud();
  } else if (m.t === 'in') {
    const p = App.roster.find(x => x.conn === conn); if (p) App.remoteIn[p.id] = { x: +m.x || 0, z: +m.z || 0, d: !!m.d };
  }
}
async function joinRoom(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  if (code.length !== 5) { onlineScreen(t('notFound')); return; }
  leaveNet();
  App.mode = 'client'; App.code = code; App.roster = []; App.myIds = [];
  App.screen = 'connecting'; connectingScreen();
  try {
    App.net = await NET.join(code, {
      open: conn => {
        App.hostConn = conn;
        conn.onmsg = m => clientMsg(m);
        conn.onclose = () => { if (App.mode === 'client') { leaveNet(); toast(t('hostLeft'), 3000); goMenu(); } };
        conn.send({ t: 'hello', name: myName() });
      },
      error: type => { leaveNet(); onlineScreen(type === 'peer-unavailable' ? t('notFound') : t('netErr')); }
    });
  } catch (e) { leaveNet(); onlineScreen(t('netErr')); }
}
function clientMsg(m) {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'welcome') { App.myIds = [m.id]; }
  else if (m.t === 'lobby') {
    App.roster = m.roster.map(p => ({ ...p, kind: App.myIds.includes(p.id) ? 'local' : p.kind, dev: App.myIds.includes(p.id) ? 'k1' : null }));
    settings.target = m.target;
    if (App.screen === 'connecting' || App.screen === 'lobby') { App.screen = 'lobby'; lobbyScreen(); }
  }
  else if (m.t === 'start') { App.W = { roster: App.roster.map(p => ({ ...p })), ps: [], ts: new Array(NT).fill(0), pu: [], scores: {}, phase: 'count', timer: 3, round: 1, target: settings.target }; App.labels = true; showGameUI(); }
  else if (m.t === 's' && App.W) applySnap(m);
  else if (m.t === 'full') { leaveNet(); onlineScreen(t('full')); }
  else if (m.t === 'kick') { leaveNet(); goMenu(); }
  else if (m.t === 'lobbyBack') { App.W = null; App.screen = 'lobby'; hideGameUI(); lobbyScreen(); }
}
const r2 = v => Math.round(v * 100) / 100;
function snapshot(W, ev) {
  return { t: 's', ph: W.phase, tm: r2(W.timer), rd: W.round, sc: W.scores, w: W.winner, c: W.champ, ts: W.ts.join(''),
    ro: W.roster.map(r => [r.id, r.name, r.color]),
    ps: W.ps.map(p => [p.id, r2(p.x), r2(p.z), r2(p.y), r2(p.face), p.alive ? 1 : 0, p.fall ? 1 : 0, p.dashT > 0 ? 1 : 0, p.pw ? KINDS.indexOf(p.pw) + 1 : 0, r2(p.vx), r2(p.vz)]),
    pu: W.pu.map(u => [u.id, r2(u.x), r2(u.z), KINDS.indexOf(u.k)]), ev };
}
function applySnap(s) {
  const W = App.W, now = performance.now() / 1000;
  W.phase = s.ph; W.timer = s.tm; W.round = s.rd; W.scores = s.sc; W.winner = s.w; W.champ = s.c;
  W.ts = s.ts.split('').map(Number);
  W.roster = s.ro.map(([id, name, color]) => ({ id, name, color }));
  const old = new Map(W.ps.map(p => [p.id, p]));
  W.ps = s.ps.map(a => { const p = old.get(a[0]) || {}; return Object.assign(p, { id: a[0], x: a[1], z: a[2], y: a[3], face: a[4], alive: !!a[5], fall: !!a[6], dashT: a[7] ? 0.1 : 0, pw: a[8] ? KINDS[a[8] - 1] : null, vx: a[9], vz: a[10], _t: now }); });
  W.pu = s.pu.map(a => ({ id: a[0], x: a[1], z: a[2], k: KINDS[a[3]] }));
  if (s.ev && s.ev.length) fx(s.ev, W);
}
function leaveNet() {
  if (App.net) { try { App.net.close(); } catch (e) {} }
  App.net = null; App.conns = new Map(); App.hostConn = null;
}

/* ---------------- UI ---------------- */
const ui = $('#ui');
function panel(html, wide) { ui.classList.remove('left'); ui.innerHTML = `<div class="panel${wide ? ' wide' : ''}">${html}</div>`; ui.classList.add('dim'); ui.hidden = false; const f = ui.querySelector('[data-focus]'); if (f && !matchMedia('(pointer:coarse)').matches) f.focus(); }
function on(sel, fn) { const el = ui.querySelector(sel); if (el) el.addEventListener('click', e => { audio(); sfx.click(); fn(e); }); }
let toastT = 0;
function toast(msg, ms) { const el = $('#toast'); el.textContent = msg; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, ms || 2000); }
let bigT = 0;
function bigText(s, ms) { const el = $('#big'); if (App.screen !== 'game' && App.screen !== 'pause') { el.hidden = true; return; } el.textContent = s; el.hidden = false; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); clearTimeout(bigT); bigT = setTimeout(() => { el.hidden = true; }, ms || 800); }
function menuScreen() {
  App.screen = 'menu';
  panel(`<div class="logo">Tosla</div><p class="tag">${esc(t('tagline'))}</p>
    <button class="btn main" id="bLocal" data-focus>${esc(t('local'))}<small>${esc(t('localD'))}</small></button>
    <button class="btn blue" id="bOnline">${esc(t('online'))}<small>${esc(t('onlineD'))}</small></button>
    <div class="row"><button class="btn" id="bHow">${esc(t('how'))}</button><button class="btn" id="bSet">${esc(t('settings'))}</button></div>
    <div class="small">${esc(t('full8'))} · ${esc(t('footer'))} · <a href="privacy.html" target="_blank" rel="noopener">${esc(t('privacy'))}</a>${deferredInstall ? ` · <a href="#" id="bInst">${esc(t('install'))}</a>` : ''}</div>`);
  ui.classList.add('left');
  on('#bLocal', () => { leaveNet(); App.mode = 'local'; App.roster = []; App.myIds = []; App.nextId = 1; addLocal('k1'); for (let i = 0; i < 3; i++) addBot(); App.screen = 'lobby'; lobbyScreen(); });
  on('#bOnline', () => onlineScreen());
  on('#bHow', howScreen); on('#bSet', () => settingsScreen(menuScreen));
  on('#bInst', async e => { e.preventDefault(); if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; menuScreen(); } });
}
function onlineScreen(err) {
  App.screen = 'online';
  panel(`<h2>${esc(t('online'))}</h2>
    <label class="small" for="nm">${esc(t('name'))}</label><input type="text" class="name" id="nm" maxlength="14" value="${esc(settings.name)}" placeholder="${esc(t('player', { n: 1 }))}">
    <button class="btn main" id="bCreate" data-focus>${esc(t('create'))}</button>
    <div class="small">${esc(t('code'))}</div>
    <div class="row"><input type="text" id="code" maxlength="5" autocomplete="off" spellcheck="false" placeholder="ABCDE" value="${esc(QS.get('room') || '')}"><button class="btn blue" id="bJoin" style="margin-top:0;max-width:140px">${esc(t('joinBtn'))}</button></div>
    ${err ? `<div class="err">${esc(err)}</div>` : ''}
    <button class="btn" id="bBack">${esc(t('back'))}</button>`);
  const nm = ui.querySelector('#nm'); nm.addEventListener('change', () => { settings.name = nm.value.trim().slice(0, 14); saveSettings(); });
  on('#bCreate', () => { settings.name = nm.value.trim().slice(0, 14); saveSettings(); hostRoom(); });
  on('#bJoin', () => { settings.name = nm.value.trim().slice(0, 14); saveSettings(); joinRoom(ui.querySelector('#code').value); });
  ui.querySelector('#code').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(e.target.value); });
  on('#bBack', goMenu);
}
function connectingScreen() { panel(`<h2>${esc(t('connecting'))}</h2><div class="small">${esc(App.code)}</div><button class="btn" id="bBack">${esc(t('back'))}</button>`); on('#bBack', () => { leaveNet(); goMenu(); }); }
function devLabel(p) {
  if (p.kind === 'bot') return t('bot');
  if (p.kind === 'net' || p.kind === 'remote') return t('net');
  if (App.mode === 'client') return t('net');
  if (p.dev === 'k1') return touchIn.used ? t('touch') : t('k1');
  if (p.dev === 'k2') return t('k2');
  if (p.dev && p.dev[0] === 'p') return t('pad', { n: +p.dev.slice(1) + 1 });
  return '';
}
function lobbyScreen() {
  App.screen = 'lobby';
  const canEdit = App.mode !== 'client';
  const list = App.roster.map((p, i) => `<div class="pl"><span class="dot" style="background:${p.color}"></span><span class="who">${esc(p.name)}${isMine(p.id) && App.mode !== 'local' ? ' ★' : ''}<br><span class="dev">${esc(devLabel(p))}</span></span>${canEdit && i > 0 ? `<button class="x" data-rm="${p.id}" aria-label="×">×</button>` : ''}</div>`).join('');
  const link = location.origin + location.pathname + '?room=' + App.code;
  panel(`<h2>${esc(t('lobby'))}</h2>
    ${App.mode === 'host' ? `<div class="small" style="margin-top:0">${esc(t('share'))}</div><div class="codebox">${esc(App.code)}</div><button class="btn" id="bCopy" style="margin-top:4px;min-height:44px">${esc(t('copy'))}</button>` : ''}
    <div class="players">${list}</div>
    ${canEdit ? `<div class="row"><button class="btn" id="bAddP"${App.roster.length >= MAXP ? ' disabled' : ''}>${esc(t('addPlayer'))}</button><button class="btn" id="bAddB"${App.roster.length >= MAXP ? ' disabled' : ''}>${esc(t('addBot'))}</button></div>
      <div class="small">${esc(t('pressA'))}</div>
      <div class="set"><span>${esc(t('target'))}</span><div class="seg">${[3, 5, 7].map(n => `<button data-tg="${n}" aria-pressed="${settings.target === n}">${n}</button>`).join('')}</div></div>
      <button class="btn main" id="bStart" data-focus${App.roster.length < 2 ? ' disabled' : ''}>${esc(t('start'))}</button>` : `<div class="small">${esc(t('waiting'))}</div>`}
    <button class="btn" id="bBack">${esc(t('back'))}</button>`, true);
  ui.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => removeP(+b.dataset.rm)));
  ui.querySelectorAll('[data-tg]').forEach(b => b.addEventListener('click', () => { settings.target = +b.dataset.tg; saveSettings(); syncLobby(); }));
  on('#bAddP', () => { if (!App.roster.some(p => p.dev === 'k2')) addLocal('k2'); else { const pad = [0, 1, 2, 3].find(i => padState(i) && !App.roster.some(p => p.dev === 'p' + i)); if (pad !== undefined) addLocal('p' + pad); else toast(t('pressA'), 2200); } });
  on('#bAddB', addBot);
  on('#bStart', startMatch);
  on('#bCopy', async () => { try { await navigator.clipboard.writeText(link); toast(t('copied')); } catch (e) { toast(link, 4000); } });
  on('#bBack', () => { leaveNet(); goMenu(); });
}
function howScreen() {
  App.screen = 'how';
  panel(`<h2>${esc(t('how'))}</h2><p style="line-height:1.55;font-weight:600;text-align:left">${esc(t('howText'))}</p>
    <div class="players">${KINDS.map(k => `<div class="pl"><span class="dot" style="background:${KCOL[k]};border-radius:6px;transform:rotate(45deg) scale(.8)"></span><span class="who">${esc(t({ speed: 'pSpeed', heavy: 'pHeavy', mega: 'pMega' }[k]))}</span></div>`).join('')}</div>
    <button class="btn main" id="bBack" data-focus>${esc(t('close'))}</button>`);
  on('#bBack', menuScreen);
}
function settingsScreen(back) {
  App.screen = 'settings';
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-k="${key}" data-v="${v}" aria-pressed="${String(settings[key]) === String(v)}">${esc(l)}</button>`).join('')}</div>`;
  panel(`<h2>${esc(t('settings'))}</h2>
    <div class="set"><span>${esc(t('sound'))}</span>${seg('sound', [[true, 'On'], [false, 'Off']])}</div>
    <div class="set"><span>${esc(t('music'))}</span>${seg('music', [[true, 'On'], [false, 'Off']])}</div>
    <div class="set"><span>${esc(t('quality'))}</span>${seg('quality', [['low', t('qLow')], ['high', t('qHigh')]])}</div>
    <div class="set"><label for="lg">${esc(t('language'))}</label><select id="lg">${Object.keys(LANGS).map(k => `<option value="${k}"${k === lang ? ' selected' : ''}>${esc(LANGS[k].langName)}</option>`).join('')}</select></div>
    <div class="set"><label for="nm">${esc(t('name'))}</label><input type="text" class="name" id="nm" maxlength="14" style="max-width:55%" value="${esc(settings.name)}"></div>
    <button class="btn main" id="bBack" data-focus>${esc(t('close'))}</button>`);
  ui.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.k, v = b.dataset.v === 'true' ? true : b.dataset.v === 'false' ? false : b.dataset.v;
    const reload = k === 'quality' && settings.quality !== v;
    settings[k] = v; saveSettings();
    if (k === 'music' && musicGain) musicGain.gain.value = v ? 0.22 : 0;
    if (reload) { location.reload(); return; }
    settingsScreen(back);
  }));
  ui.querySelector('#lg').addEventListener('change', e => { lang = e.target.value; store.set('lang', lang); document.documentElement.lang = lang; settingsScreen(back); });
  const nm = ui.querySelector('#nm'); nm.addEventListener('change', () => { settings.name = nm.value.trim().slice(0, 14); saveSettings(); const me = App.roster.find(p => p.kind === 'local' && p.dev === 'k1'); if (me && App.mode !== 'client') { me.name = myName(); } });
  on('#bBack', () => back());
}
function showGameUI() {
  App.screen = 'game'; ui.hidden = true; ui.innerHTML = ''; ui.classList.remove('dim');
  $('#hud').hidden = false; $('#pauseBtn').hidden = false; $('#touch').hidden = !touchIn.used; $('#dashBtn').textContent = t('dash');
  hud();
}
function hideGameUI() { $('#hud').hidden = true; $('#pauseBtn').hidden = true; $('#touch').hidden = true; $('#big').hidden = true; }
function hud() {
  const W = App.W; if (!W || App.mode === 'attract') return;
  $('#hud').innerHTML = W.roster.map(r => {
    const p = W.ps.find(x => x.id === r.id), sc = W.scores[r.id] || 0;
    return `<div class="chip${p && (!p.alive || p.fall) ? ' out' : ''}"><span class="dot" style="background:${r.color}"></span>${esc(r.name)}<span class="pips">${Array.from({ length: W.target }, (_, i) => `<i class="${i < sc ? 'on' : ''}"></i>`).join('')}</span></div>`;
  }).join('');
}
function pauseMenu() {
  if (App.screen !== 'game') return;
  App.screen = 'pause';
  panel(`<h2>${esc(t('paused'))}</h2>
    <button class="btn main" id="bRes" data-focus>${esc(t('resume'))}</button>
    ${App.mode !== 'client' ? `<button class="btn" id="bLobby">${esc(t('lobby'))}</button>` : ''}
    <button class="btn" id="bSet">${esc(t('settings'))}</button>
    <button class="btn" id="bLeave">${esc(t('leave'))}</button>`);
  on('#bRes', resumeGame);
  on('#bLobby', backToLobby);
  on('#bSet', () => settingsScreen(() => { App.screen = 'game'; pauseMenu(); }));
  on('#bLeave', () => { leaveNet(); goMenu(); });
}
function resumeGame() { App.screen = 'game'; ui.hidden = true; ui.innerHTML = ''; ui.classList.remove('dim'); }
function backToLobby() {
  hideGameUI(); App.W = null;
  if (App.mode === 'host') broadcast({ t: 'lobbyBack' });
  App.screen = 'lobby'; lobbyScreen(); syncLobby();
}
function showChamp(r) {
  setTimeout(() => {
    if (App.screen !== 'game') return;
    App.screen = 'champ'; $('#big').hidden = true;
    panel(`<div class="logo" style="font-size:40px">🏆</div><h2>${esc(r ? t('champion', { name: r.name }) : t('draw'))}</h2>
      <div class="players">${App.W.roster.slice().sort((a, b) => (App.W.scores[b.id] || 0) - (App.W.scores[a.id] || 0)).map(p => `<div class="pl"><span class="dot" style="background:${p.color}"></span><span class="who">${esc(p.name)}</span><b>${App.W.scores[p.id] || 0}</b></div>`).join('')}</div>
      ${App.mode !== 'client' ? `<button class="btn main" id="bAgain" data-focus>${esc(t('again'))}</button><button class="btn" id="bLobby">${esc(t('lobby'))}</button>` : `<div class="small">${esc(t('waiting'))}</div>`}
      <button class="btn" id="bLeave">${esc(t('menu'))}</button>`);
    on('#bAgain', startMatch);
    on('#bLobby', backToLobby);
    on('#bLeave', () => { leaveNet(); goMenu(); });
  }, 1600);
}
function goMenu() { hideGameUI(); App.myIds = []; App.roster = []; startAttract(); menuScreen(); }
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; if (App.screen === 'menu') menuScreen(); });

/* ---------------- main loop ---------------- */
let last = performance.now(), acc = 0, rt = 0, lastRaf = 0, ticker = null;
function frame() {
  requestAnimationFrame(frame);
  lastRaf = performance.now();
  simFrame(lastRaf, true);
}
// Keeps a hosted match running when the host's tab is hidden or the window is covered (no animation frames).
function ensureTicker() {
  const need = App.mode === 'host';
  if (need && !ticker) {
    try { ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(function(){postMessage(0)},30)'], { type: 'text/javascript' }))); ticker.onmessage = () => { const n = performance.now(); if (n - lastRaf > 120) simFrame(n, false); }; } catch (e) { ticker = null; }
  } else if (!need && ticker) { ticker.terminate(); ticker = null; }
}
function simFrame(now, draw) {
  ensureTicker();
  const dt = Math.min(0.1, Math.max(0, now - last) / 1000); last = now;
  if (App.frozen) { if (draw) renderWorld(App.W, 0, rt); return; }
  rt += dt;
  pollLobbyPads();
  musicTick();
  const W = App.W;
  if (W && App.mode !== 'client') {
    const running = !App.simPaused && (App.screen === 'game' || App.screen === 'champ' || App.mode === 'attract' || (App.screen === 'pause' && App.mode === 'host') || (App.screen === 'settings' && App.mode === 'host'));
    if (running) {
      const li = (App.mode === 'local' || App.mode === 'host') && (App.screen === 'game') ? localInputs() : {};
      acc += dt;
      let steps = 0;
      while (acc >= DT && steps < 6) {
        for (const p of W.ps) {
          const info = W.roster.find(r => r.id === p.id); if (!info) continue;
          if (info.kind === 'bot') botThink(W, p, DT);
          else if (li[p.id]) p.inp = li[p.id];
          else if (App.remoteIn[p.id]) p.inp = App.remoteIn[p.id];
          else if (App.screen !== 'game') p.inp = { x: 0, z: 0, d: false };
        }
        step(W, DT); acc -= DT; steps++;
        if (App.mode === 'attract' && W.phase === 'end' && W.timer < 0.1) { W.scores = {}; }
        if (App.mode === 'attract' && W.phase === 'match') resetRound(W);
      }
      if (acc > DT * 6) acc = 0;
      const ev = W.events.splice(0);
      if (App.mode !== 'attract') {
        fx(ev, W);
        if (App.mode === 'host') { App.evBuf = (App.evBuf || []).concat(ev); App.sendT -= dt; if (App.sendT <= 0) { App.sendT = 1 / 20; broadcast(snapshot(W, App.evBuf)); App.evBuf = []; } }
        if (ev.some(e => e.e === 'fall' || e.e === 'round' || e.e === 'win')) hud();
      } else if (W.phase === 'end' && W.timer <= 0.05) resetRound(W);
    }
  } else if (W && App.mode === 'client' && App.hostConn) {
    App.sendT -= dt;
    if (App.sendT <= 0) { App.sendT = 1 / 30; const li = App.screen === 'game' ? localInputs() : {}; const mine = li[App.myIds[0]] || { x: 0, z: 0, d: false }; App.hostConn.send({ t: 'in', x: r2(mine.x), z: r2(mine.z), d: mine.d ? 1 : 0 }); }
    if (App.lastHud === undefined || rt - App.lastHud > 0.5) { App.lastHud = rt; hud(); }
  }
  if (draw) renderWorld(App.W, dt, rt);
}

/* ---------------- test & screenshot hooks ---------------- */
function scene_(name) {
  const names = ['Ada', 'Kai', 'Mia', 'Leo', 'Zeynep', 'Yuki'];
  const mk = n => names.slice(0, n).map((nm, i) => ({ id: i + 1, name: nm, color: COLORS[i], kind: 'bot' }));
  App.frozen = false; ui.hidden = true;
  if (name === 'menu') { goMenu(); for (let i = 0; i < 240; i++) { for (const p of App.W.ps) botThink(App.W, p, DT); step(App.W, DT); } App.W.events = []; return true; }
  App.mode = 'local'; App.roster = mk(6); App.myIds = [1]; App.labels = true;
  App.W = newWorld(App.roster, 5, 42); const W = App.W;
  W.scores = { 1: 2, 2: 1, 3: 3, 4: 0, 5: 1, 6: 2 }; W.round = 9;
  showGameUI(); $('#big').hidden = true;
  const run = s => { for (let i = 0; i < s * 60; i++) { for (const p of W.ps) botThink(W, p, DT); step(W, DT); } };
  if (name === 'action') {
    W.phase = 'play'; W.el = 20;
    const gone = [], R = rng(5);
    TILES.forEach((tl, i) => { if (tl.ring === 4 && R() < 0.55) gone.push(i); if (tl.ring === 3 && R() < 0.18) gone.push(i); });
    gone.forEach(i => { W.ts[i] = 2; dropClock[i] = -100; });
    const sh = TILES.findIndex((tl, i) => tl.ring === 3 && W.ts[i] === 0); W.ts[sh] = 1; W.tt[sh] = 99;
    const pos = [[-1.2, 0.6, 1.2], [0.1, 0.9, -1.9], [3.2, -2.2, 2.6], [-3.6, -2.4, 0.4], [2.4, 3.0, -0.6], [-2.2, 3.6, 2.2]];
    W.ps.forEach((p, i) => { const [x, z, f] = pos[i]; Object.assign(p, { x, z, face: f, vx: Math.sin(f) * 4, vz: Math.cos(f) * 4, alive: true, fall: false, y: 0 }); });
    W.ps[0].dashT = 0.2; W.ps[0].face = Math.atan2(W.ps[1].x - W.ps[0].x, W.ps[1].z - W.ps[0].z); W.ps[0].pw = 'mega'; W.ps[0].pwT = 5;
    W.ps[4].pw = 'speed'; W.ps[4].pwT = 5;
    W.pu = [{ id: 90, x: TILES[TILES.findIndex(tl => tl.q === 2 && tl.r === -2)].x, z: TILES[TILES.findIndex(tl => tl.q === 2 && tl.r === -2)].z, k: 'heavy' }];
    const fallen = W.ps[5]; Object.assign(fallen, { x: 6.5, z: 5.2, y: -1.2, fall: true });
    setTimeout(() => { fx([{ e: 'bump', x: (W.ps[0].x + W.ps[1].x) / 2, z: (W.ps[0].z + W.ps[1].z) / 2, s: 14 }], W); shake = 0; }, 1900);
    App.simPaused = true;
  }
  if (name === 'round') { W.phase = 'play'; run(14); W.phase = 'end'; W.timer = 3; W.winner = 3; }
  if (name === 'champ') { W.phase = 'play'; run(12); W.scores[3] = 5; W.champ = 3; W.phase = 'match'; }
  W.events = []; hud();
  if (name === 'round') { App.screen = 'game'; bigText(t('wins', { name: 'Mia' }), 1e9); }
  if (name === 'champ') { for (let i = 0; i < 6; i++) spawnParticles('confetti', (i - 3) * 2, 3, -1, 16, COLORS[i]); App.screen = 'game'; showChamp(W.roster[2]); }
  if (name === 'lobby') {
    hideGameUI(); App.W = null; startAttract(); for (let i = 0; i < 200; i++) { for (const p of App.W.ps) botThink(App.W, p, DT); step(App.W, DT); }
    App.mode = 'host'; App.code = 'K7TQP';
    App.roster = [{ id: 1, name: myName() === t('player', { n: 1 }) ? 'Ada' : myName(), color: COLORS[0], kind: 'local', dev: 'k1' }, { id: 2, name: 'Kai', color: COLORS[1], kind: 'remote' }, { id: 3, name: 'Mia', color: COLORS[2], kind: 'remote' }, { id: 4, name: t('player', { n: 2 }), color: COLORS[3], kind: 'local', dev: 'p0' }, { id: 5, name: t('bot') + ' 1', color: COLORS[4], kind: 'bot' }];
    App.myIds = [1, 4]; lobbyScreen();
  }
  return true;
}
window.__tosla = { App, step, newWorld, resetRound, botThink, tileIndex, TILES, scene: scene_, freeze(v) { App.frozen = v; }, startMatch, hostRoom, joinRoom, addBot, addLocal, menuScreen, keys, t };

/* ---------------- boot ---------------- */
document.documentElement.lang = lang;
document.title = t('title');
try { initRenderer(); } catch (e) { ui.innerHTML = '<div class="panel"><h2>WebGL</h2><p>This game needs WebGL. Please update your browser or graphics driver.</p></div>'; throw e; }
startAttract();
if (QS.get('room')) onlineScreen(); else menuScreen();
requestAnimationFrame(frame);
['pointerdown', 'keydown'].forEach(n => window.addEventListener(n, () => audio(), { once: true }));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
document.getElementById('pauseBtn').addEventListener('click', () => { audio(); pauseMenu(); });
