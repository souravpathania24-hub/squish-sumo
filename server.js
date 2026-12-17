// Squish Sumo authoritative server. One shared room per mode; bots fill empty seats.
const WebSocket = require('ws');
const wss = new WebSocket.Server({ port: process.env.PORT || 8080 });
const BN = ['Blobert','Sir Squish','Gloop','Jelly Roll','Wobbles','Zorp','Mochi','Gumdrop','Splat','Boing','Pudding','Gooey'];
const MODES = {
  classic: { bots: 9,  R0: 300, Rm: 105, sr: 4,   ob: 0, rs: 1,   pu: 0, ev: 0 },
  jungle:  { bots: 9,  R0: 300, Rm: 110, sr: 4,   ob: 5, rs: 1,   pu: 1, ev: 0 },
  crowd:   { bots: 29, R0: 230, Rm: 85,  sr: 4.5, ob: 0, rs: .66, pu: 1, ev: 0 },
  chaos:   { bots: 11, R0: 290, Rm: 100, sr: 5,   ob: 3, rs: 1,   pu: 1, ev: 1 },
};
const DT = 1 / 60;
let nid = 1;
const rnd = (a, b) => a + Math.random() * (b - a);
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };
const rooms = {};
const MAX_PRIVATE = 8; // max real players in a private room
function mkRoom(mode, priv, auto) {
  mode = MODES[mode] ? mode : 'classic';
  let key = mode;
  if (priv) { do { key = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join(''); } while (rooms[key]); }
  return rooms[key] = { k: key, mode, M: MODES[mode], priv: !!priv, auto: !!auto, go: false, hostId: 0, ents: [], queue: [], phase: 'lobby', pt: 10, R: MODES[mode].R0, T: 0, tick: 0, evs: [], hd: 0, obs: [], pk: [], pu: 3, ev: { k: 0, t: 7, wx: 0, wy: 0 } };
}
for (const k in MODES) mkRoom(k, false);
const humanCount = rm => rm.ents.concat(rm.queue).filter(e => !e.bot).length;
const alive = rm => rm.ents.filter(e => !e.falling);

function mk(rm, ws, name, skin, bot) {
  const r = (bot ? rnd(21, 27) : 24) * rm.M.rs;
  return { id: nid++, x: 0, y: 0, vx: 0, vy: 0, r, r0: r, mg: 0, tb: 0, cd: 0, dt: 0, fall: 0, falling: false, last: null, lt: 0,
    skin, name, bot, k: 0, place: 0, ws, rm, inp: { x: 0, y: 0, m: 0 }, ait: 0, tg: null, sk: rnd(.7, 1) };
}
wss.on('connection', ws => {
  let me = null;
  ws.on('message', d => {
    let m; try { m = JSON.parse(d); } catch (e) { return; }
    if (m.t === 'join' && !me) {
      let rm;
      if (m.c) { rm = rooms[String(m.c).toUpperCase()]; if (!rm || !rm.priv) return send(ws, { t: 'err', m: 'Room not found. Check the code.' }); }
      else if (m.p) rm = mkRoom(m.m, true, m.a);
      else rm = rooms[m.m] && !rooms[m.m].priv ? rooms[m.m] : rooms.classic;
      if (rm.priv && humanCount(rm) >= MAX_PRIVATE) return send(ws, { t: 'err', m: 'Room is full (8 players max).' });
      me = mk(rm, ws, String(m.n || 'Blob').replace(/[<>&"']/g, '').slice(0, 12) || 'Blob', (m.s | 0) % 6, false);
      if (rm.priv && !rm.hostId) rm.hostId = me.id;
      send(ws, { t: 'init', id: me.id, c: rm.priv ? rm.k : '', mode: rm.mode });
      if (rm.phase === 'lobby' || (rm.phase === 'count' && rm.ents.length < rm.M.bots + 1)) rm.ents.push(me);
      else { rm.queue.push(me); send(ws, { t: 'q' }); }
    } else if (me && m.t === 'i') {
      const x = +m.x || 0, y = +m.y || 0, l = Math.hypot(x, y) || 1;
      me.inp = { x: x / l, y: y / l, m: Math.min(1, Math.max(0, +m.m || 0)) };
    } else if (me && m.t === 'rtc' && me.rm.priv && JSON.stringify(m.d || '').length < 8000) {
      for (const e of me.rm.ents.concat(me.rm.queue)) if (!e.bot && e !== me && (m.to === 0 || e.id === m.to)) send(e.ws, { t: 'rtc', from: me.id, d: m.d });
    } else if (me && m.t === 'go') { if (me.rm.priv && me.rm.hostId === me.id && me.rm.phase === 'lobby') me.rm.go = true;
    } else if (me && m.t === 'd') dash(me, +m.x || me.inp.x, +m.y || me.inp.y);
  });
  ws.on('close', () => { if (me) { const rm = me.rm; rm.ents = rm.ents.filter(e => e !== me); rm.queue = rm.queue.filter(e => e !== me); if (rm.hostId === me.id) { const n = rm.ents.concat(rm.queue).find(e => !e.bot); rm.hostId = n ? n.id : 0; } } });
});

function dash(e, dx, dy) {
  if (e.rm.phase !== 'play' || e.cd > 0 || e.falling) return;
  let d = Math.hypot(dx, dy);
  if (!d) { dx = e.vx; dy = e.vy; d = Math.hypot(dx, dy) || 1; }
  e.vx += dx / d * 560; e.vy += dy / d * 560; e.cd = e.tb > 0 ? .3 : 1.4; e.dt = .28;
}
function startRound(rm) {
  const M = rm.M, seats = M.bots + 1;
  rm.ents = rm.ents.filter(e => !e.bot);
  while (rm.queue.length && rm.ents.length < seats) rm.ents.push(rm.queue.shift());
  for (let i = 0; rm.ents.length < seats; i++) rm.ents.push(mk(rm, null, BN[i % 12] + (i >= 12 ? ' ' + (1 + Math.floor(i / 12)) : ''), Math.floor(Math.random() * 6), true));
  rm.ents.sort(() => Math.random() - .5);
  const rr = M.R0 * .63;
  rm.ents.forEach((e, i) => {
    const a = i * Math.PI * 2 / rm.ents.length;
    Object.assign(e, { x: Math.cos(a) * rr, y: Math.sin(a) * rr, vx: 0, vy: 0, cd: 0, dt: 0, mg: 0, tb: 0, fall: 0, falling: false, last: null, lt: 0, k: 0, place: 0, inp: { x: 0, y: 0, m: 0 } });
  });
  rm.obs = [];
  for (let i = 0; i < M.ob; i++) { const a = i * Math.PI * 2 / M.ob + .5; rm.obs.push({ x: Math.cos(a) * M.R0 * .38, y: Math.sin(a) * M.R0 * .38, r: 26 }); }
  rm.pk = []; rm.pu = 3; rm.ev = { k: 0, t: 7, wx: 0, wy: 0 };
  rm.R = M.R0; rm.T = 0; rm.hd = 0; rm.go = false; rm.phase = 'count'; rm.pt = 4;
}
function botInput(rm, b, dt) {
  b.ait -= dt;
  if (b.ait <= 0) {
    b.ait = rnd(.25, .6); let bd = 1e9, be = null;
    for (const o of rm.ents) { if (o === b || o.falling) continue; const d = Math.hypot(o.x - b.x, o.y - b.y); if (d < bd) { bd = d; be = o; } }
    b.tg = be;
  }
  const cd = Math.hypot(b.x, b.y); let dx = 0, dy = 0;
  if (cd > rm.R - 75) { dx = -b.x / cd; dy = -b.y / cd; }
  else if (b.tg && !b.tg.falling) {
    dx = b.tg.x - b.x; dy = b.tg.y - b.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    if (d < 125 && b.cd <= 0 && cd < rm.R - 90 && Math.random() < dt * 2.2) dash(b, dx, dy);
  }
  b.inp = { x: dx, y: dy, m: b.sk };
}
function step(rm, dt) {
  const M = rm.M, ev = rm.ev, L = rm.ents;
  rm.T += dt; rm.R = rm.T < 4 ? M.R0 : Math.max(M.Rm, M.R0 - (rm.T - 4) * M.sr);
  for (const b of L) {
    b.cd = Math.max(0, b.cd - dt); b.dt = Math.max(0, b.dt - dt); b.lt = Math.max(0, b.lt - dt);
    b.mg = Math.max(0, b.mg - dt); b.tb = Math.max(0, b.tb - dt); b.r = b.r0 * (b.mg > 0 ? 1.5 : 1);
    if (b.falling) { b.fall += dt * 1.3; b.x += b.vx * dt; b.y += b.vy * dt; continue; }
    if (b.bot) botInput(rm, b, dt);
    const a = (b.bot ? 760 : 900) * b.inp.m;
    b.vx += b.inp.x * a * dt + (ev.k === 'wind' ? ev.wx * dt : 0);
    b.vy += b.inp.y * a * dt + (ev.k === 'wind' ? ev.wy * dt : 0);
    const f = Math.exp(-(ev.k === 'slip' ? .45 : 2.4) * dt); b.vx *= f; b.vy *= f; b.x += b.vx * dt; b.y += b.vy * dt;
    if (Math.hypot(b.x, b.y) > rm.R + b.r * .2) {
      b.falling = true; b.fall = .01; b.place = alive(rm).length + 1;
      const k = b.last && b.lt > 0 && b.last !== b ? b.last : null;
      if (k) { k.k++; rm.evs.push(['k', k.id, b.name, k.name, Math.round(b.x), Math.round(b.y)]); }
      send(b.ws, { t: 'out', p: b.place, k: b.k });
    }
  }
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i], b = L[j]; if (a.falling || b.falling) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), rr = a.r + b.r;
    if (d < rr && d > 0) {
      const nx = dx / d, ny = dy / d, ov = rr - d;
      a.x -= nx * ov / 2; a.y -= ny * ov / 2; b.x += nx * ov / 2; b.y += ny * ov / 2;
      const m1 = a.r * a.r * (a.dt > 0 ? 2.4 : 1), m2 = b.r * b.r * (b.dt > 0 ? 2.4 : 1), vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (vn < 0) {
        const e = ev.k === 'boing' ? 2 : 1.15, j2 = -(1 + e) * vn / (1 / m1 + 1 / m2);
        a.vx -= j2 * nx / m1; a.vy -= j2 * ny / m1; b.vx += j2 * nx / m2; b.vy += j2 * ny / m2;
        a.last = b; b.last = a; a.lt = b.lt = 3; rm.evs.push(['b', a.id, b.id, Math.round(-vn)]);
      }
    }
  }
  for (const b of L) {
    if (b.falling) continue;
    for (const o of rm.obs) {
      const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy), rr = b.r + o.r;
      if (d < rr && d > 0) {
        const nx = dx / d, ny = dy / d; b.x = o.x + nx * rr; b.y = o.y + ny * rr;
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) { b.vx -= 2.7 * vn * nx; b.vy -= 2.7 * vn * ny; rm.evs.push(['b', b.id, 0, Math.round(-vn)]); }
      }
    }
    for (const q of rm.pk) if (Math.hypot(b.x - q.x, b.y - q.y) < b.r + 18) { q.dead = 1; if (q.k === 'M') b.mg = 7; else b.tb = 6; }
  }
  rm.pk = rm.pk.filter(q => !q.dead);
  rm.obs = rm.obs.filter(o => Math.hypot(o.x, o.y) + o.r < rm.R + 8);
  if (M.pu && rm.T > 3) {
    rm.pu -= dt;
    if (rm.pu <= 0 && rm.pk.length < 3) { rm.pu = rnd(5, 8); const a = rnd(0, 7), d = rnd(0, rm.R * .6); rm.pk.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, k: Math.random() < .5 ? 'M' : 'T' }); }
  }
  if (M.ev && rm.T > 3) {
    ev.t -= dt;
    if (ev.t <= 0) {
      if (ev.k) { ev.k = 0; ev.t = rnd(5, 9); }
      else { ev.k = ['slip', 'wind', 'boing'][Math.floor(Math.random() * 3)]; ev.t = 6; const a = rnd(0, 7); ev.wx = Math.cos(a) * 170; ev.wy = Math.sin(a) * 170; }
    }
  }
}
function loop(rm) {
  const humans = rm.ents.some(e => !e.bot);
  if (!humans && rm.phase !== 'lobby') { rm.phase = 'lobby'; rm.pt = 10; rm.ents = []; rm.obs = []; rm.pk = []; return; }
  if (rm.phase === 'lobby') {
    if (rm.priv && !rm.auto) { if (humans && rm.go) startRound(rm); }
    else { if (rm.ents.filter(e => !e.bot).length >= 2 && rm.pt > 4) rm.pt = 4; if (humans && (rm.pt -= DT) <= 0) startRound(rm); }
  }
  else if (rm.phase === 'count') { if ((rm.pt -= DT) <= 0) { rm.phase = 'play'; rm.T = 0; } }
  else if (rm.phase === 'play') {
    step(rm, DT);
    const al = alive(rm), humAlive = al.some(e => !e.bot);
    rm.hd = humAlive ? 0 : rm.hd + DT;
    if (al.length <= 1 || rm.hd > 1.5) {
      if (al[0]) { al[0].place = 1; send(al[0].ws, { t: 'end', p: 1, k: al[0].k }); }
      rm.phase = 'over'; rm.pt = 4;
    }
  } else if (rm.phase === 'over') { step(rm, DT); if ((rm.pt -= DT) <= 0) { rm.phase = 'lobby'; rm.pt = 10; } }
  if (++rm.tick % 3 === 0) {
    if (humans || rm.queue.length) {
      const msg = JSON.stringify({ t: 's', st: rm.phase, pt: Math.ceil(Math.max(0, rm.pt)), T: rm.T, R: rm.R, n: rm.ents.length, h: rm.ents.filter(e => !e.bot).length + rm.queue.length, E: rm.ev.k, c: rm.priv ? rm.k : '', hid: rm.hostId, a: rm.auto ? 1 : 0,
        b: rm.ents.filter(e => e.fall < 1).map(e => [e.id, +e.x.toFixed(1), +e.y.toFixed(1), Math.round(e.vx), Math.round(e.vy), +e.r.toFixed(1), +e.fall.toFixed(2), e.dt > 0 ? 1 : 0, +e.cd.toFixed(1), e.skin, e.name, e.bot ? 1 : 0]),
        o: rm.obs.map(o => [Math.round(o.x), Math.round(o.y), o.r]), p: rm.pk.map(q => [Math.round(q.x), Math.round(q.y), q.k]), ev: rm.evs });
      for (const e of rm.ents.concat(rm.queue)) if (e.ws && e.ws.readyState === 1) e.ws.send(msg);
    }
    rm.evs = [];
  }
}
setInterval(() => { for (const k in rooms) { const rm = rooms[k]; loop(rm); if (rm.priv && !rm.ents.some(e => !e.bot) && !rm.queue.length) delete rooms[k]; } }, 1000 / 60);
console.log('Squish Sumo server on port ' + (process.env.PORT || 8080));
