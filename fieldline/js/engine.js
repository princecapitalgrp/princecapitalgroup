// Pure GPS maths: no DOM, no storage. Everything the app shows is derived from
// a list of fixes { lat, lon, ele, t, acc, seg }. `seg` rises after a manual pause,
// so distance is never drawn across a pause.

export const SPORTS = {
  run:  { name: 'Run',  verb: 'Running', vmax: 12, vmin: 0.6, q: 3, met: null, kcalKm: 1.0, pace: true },
  ride: { name: 'Ride', verb: 'Riding',  vmax: 32, vmin: 1.0, q: 6, met: true, pace: false },
  walk: { name: 'Walk', verb: 'Walking', vmax: 5,  vmin: 0.35, q: 2, kcalKm: 0.75, pace: true },
  hike: { name: 'Hike', verb: 'Hiking',  vmax: 5,  vmin: 0.25, q: 2, kcalKm: 0.9, pace: true },
};
const R = 6371008.8, rad = Math.PI / 180;

export function dist(a, b) {
  const s1 = Math.sin((b.lat - a.lat) * rad / 2), s2 = Math.sin((b.lon - a.lon) * rad / 2);
  const h = s1 * s1 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Live filter. Drops poor and impossible fixes, smooths the rest with a Kalman
// filter weighted by reported accuracy, and only commits a point once you have
// really moved, so standing at a crossing does not add distance.
export class Filter {
  constructor(sport, last = null) {
    this.s = SPORTS[sport]; this.k = null; this.last = last; this.seg = last ? last.seg + 1 : 0;
    this.rejected = 0; this.jumps = 0;
  }
  breakTrack() { this.k = null; this.last = null; this.seg++; }
  push(f) {
    if (!(f.acc <= 35)) { this.rejected++; return null; }
    if (this.k && f.t <= this.k.t) return null;
    if (!this.k) this.k = { lat: f.lat, lon: f.lon, t: f.t, v: f.acc * f.acc };
    else {
      const k = this.k, dt = (f.t - k.t) / 1000, d = dist(k, f);
      if (Math.max(0, d - f.acc - Math.sqrt(k.v)) / dt > this.s.vmax) {
        // A single jump is noise. Several in a row mean the old position was wrong.
        if (++this.jumps < 5) { this.rejected++; return null; }
        this.breakTrack(); this.jumps = 0; return this.push(f);
      }
      this.jumps = 0;
      const v = k.v + dt * this.s.q * this.s.q, g = v / (v + f.acc * f.acc);
      this.k = { lat: k.lat + g * (f.lat - k.lat), lon: k.lon + g * (f.lon - k.lon), t: f.t, v: (1 - g) * v };
    }
    const p = { lat: this.k.lat, lon: this.k.lon, ele: f.ele ?? null, t: f.t, acc: Math.round(f.acc), seg: this.seg };
    const step = Math.min(15, Math.max(4, f.acc * 0.6));
    if (this.last && this.last.seg === p.seg && dist(this.last, p) < step) return null;
    return (this.last = p);
  }
}

// Cumulative distance, elapsed and moving time (seconds) at every point.
export function track(pts, sport, autoPause = true) {
  const s = SPORTS[sport] || SPORTS.run, d = [0], mv = [0], el = [0];
  let gaps = 0, gapM = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], same = a.seg === b.seg, dt = Math.max(0, (b.t - a.t) / 1000);
    let m = same ? dist(a, b) : 0;
    // A few metres covered at a crawl is GPS wander while standing still.
    if (autoPause && m < 15 && m / (dt || 1) < s.vmin) m = 0;
    d.push(d[i - 1] + m);
    el.push(el[i - 1] + dt);
    mv.push(mv[i - 1] + (same && (!autoPause || m / (dt || 1) >= s.vmin) ? dt : 0));
    if (same && dt > 30 && m > 60) { gaps++; gapM += m; }
  }
  return { d, mv, el, gaps, gapM };
}

// GPS altitude wanders by several metres, so smooth it over distance and ignore
// climbs under 4 m.
export function elevation(pts, d) {
  if (pts.length < 2 || pts.filter(p => p.ele != null).length < pts.length * 0.8) return null;
  const raw = []; let prev = pts.find(p => p.ele != null).ele;
  for (const p of pts) raw.push(prev = p.ele ?? prev);
  const e = []; let lo = 0, hi = 0, sum = 0;
  for (let i = 0; i < raw.length; i++) {
    while (hi < raw.length && d[hi] <= d[i] + 75) sum += raw[hi++];
    while (d[lo] < d[i] - 75) sum -= raw[lo++];
    e.push(sum / (hi - lo));
  }
  let gain = 0, loss = 0, ref = e[0];
  for (const x of e) {
    if (x - ref >= 4) { gain += x - ref; ref = x; }
    else if (ref - x >= 4) { loss += ref - x; ref = x; }
  }
  return { e, gain, loss, max: Math.max(...e), min: Math.min(...e) };
}

// Value of ys at x, by interpolation; xs never decreases.
export function at(xs, ys, x) {
  let lo = 0, hi = xs.length - 1;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[hi]) return ys[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] < x) lo = m; else hi = m; }
  const w = xs[hi] - xs[lo];
  return w ? ys[lo] + (ys[hi] - ys[lo]) * (x - xs[lo]) / w : ys[hi];
}

export function splits(tr, unit, ele) {
  const total = tr.d.at(-1) || 0, out = [];
  for (let a = 0; a < total - 1; a += unit) {
    const b = Math.min(total, a + unit);
    if (b - a < unit * 0.02 && out.length) break;
    out.push({ n: out.length + 1, m: b - a, full: b - a >= unit - 0.5,
      sec: at(tr.d, tr.mv, b) - at(tr.d, tr.mv, a),
      climb: ele ? at(tr.d, ele.e, b) - at(tr.d, ele.e, a) : null });
  }
  return out;
}

export const EFFORTS = {
  foot: [['400 m', 400], ['1 km', 1000], ['1 mile', 1609.344], ['5 km', 5000], ['10 km', 10000], ['Half marathon', 21097.5], ['Marathon', 42195]],
  ride: [['5 km', 5000], ['10 km', 10000], ['20 km', 20000], ['40 km', 40000], ['100 km', 100000]],
};
// Fastest stretch over each distance on elapsed time: pausing never improves a record.
export function bestEfforts(tr, sport) {
  const { d, el } = tr, total = d.at(-1) || 0, out = [];
  for (const [name, m] of sport === 'ride' ? EFFORTS.ride : EFFORTS.foot) {
    if (total < m) continue;
    let best = Infinity, from = 0;
    for (let i = 0; i < d.length; i++) {
      if (d[i] + m <= total) { const s = at(d, el, d[i] + m) - el[i]; if (s < best) { best = s; from = d[i]; } }
      if (d[i] >= m) { const s = el[i] - at(d, el, d[i] - m); if (s < best) { best = s; from = d[i] - m; } }
    }
    out.push({ name, m, sec: best, from });
  }
  return out;
}

export function calories(sport, m, sec, kg, gain = 0) {
  if (!sec) return 0;
  const climb = kg * 9.81 * gain / 4184 / 0.25;
  if (sport === 'ride') {
    const v = m / sec * 3.6, met = v < 16 ? 4 : v < 19 ? 6.8 : v < 22.5 ? 8 : v < 25.5 ? 10 : 12;
    return Math.round(met * kg * sec / 3600);
  }
  return Math.round(SPORTS[sport].kcalKm * kg * m / 1000 + climb);
}

export function summarise(pts, sport, { autoPause = true, kg = 70, end = null } = {}) {
  const tr = track(pts, sport, autoPause), ele = elevation(pts, tr.d), m = tr.d.at(-1) || 0;
  const mv = tr.mv.at(-1) || 0;
  let top = 0;
  for (let i = 0, j = 0; i < pts.length; i++) {
    while (tr.el[i] - tr.el[j] > 12) j++;
    const dt = tr.el[i] - tr.el[j]; if (dt >= 6) top = Math.max(top, (tr.d[i] - tr.d[j]) / dt);
  }
  return { m, moving: mv, elapsed: pts.length ? ((end || pts.at(-1).t) - pts[0].t) / 1000 : 0, speed: mv ? m / mv : 0, top,
    gain: ele ? ele.gain : null, kcal: calories(sport, m, mv, kg, ele?.gain || 0), gaps: tr.gaps, gapM: tr.gapM,
    efforts: bestEfforts(tr, sport) };
}

// Cut a segment out of an activity: one point every 20 m.
export function cutSegment(pts, tr, a, b) {
  const lat = pts.map(p => p.lat), lon = pts.map(p => p.lon), line = [];
  for (let x = a; x < b; x += 20) line.push([at(tr.d, lat, x), at(tr.d, lon, x)]);
  line.push([at(tr.d, lat, b), at(tr.d, lon, b)]);
  return { line, m: b - a };
}

// Every time an activity rides over a segment, in the right direction. The path
// must stay within `tol` metres of each segment point, in order.
export function matchSegment(seg, pts, tr, tol = 30) {
  const L = seg.line.map(([lat, lon]) => ({ lat, lon })), cos = Math.cos(L[0].lat * rad), k = rad * R;
  // Nearest pass to q between distances d0 and d1: { x, off }.
  const near = (q, i0, d1) => {
    let best = { off: Infinity, x: 0, i: i0 };
    for (let i = i0; i < pts.length - 1 && tr.d[i] <= d1; i++) {
      if (pts[i].seg !== pts[i + 1].seg) continue;
      const ax = (pts[i].lon - q.lon) * k * cos, ay = (pts[i].lat - q.lat) * k;
      const bx = (pts[i + 1].lon - q.lon) * k * cos, by = (pts[i + 1].lat - q.lat) * k;
      const vx = bx - ax, vy = by - ay, l = vx * vx + vy * vy;
      const w = l ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / l)) : 0;
      const off = Math.hypot(ax + w * vx, ay + w * vy);
      if (off < best.off) best = { off, x: tr.d[i] + w * (tr.d[i + 1] - tr.d[i]), i };
    }
    return best;
  };
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const reach = Math.max(tol, tr.d[i + 1] - tr.d[i]);
    if (dist(pts[i], L[0]) > tol + reach) continue;
    let st = near(L[0], i, tr.d[i] + 2 * tol);
    // Around a corner the window can end short of the start, so walk on while it gets closer.
    for (let nx; (nx = near(L[0], st.i, st.x + 2 * tol)).off < st.off - 0.01;) st = nx;
    if (st.off > tol) continue;
    let pos = st, ok = true;
    for (let n = 1; n < L.length && ok; n++) {
      const step = dist(L[n - 1], L[n]);
      const nx = near(L[n], pos.i, pos.x + step + tol);
      if (nx.off > tol) ok = false; else if (nx.x >= pos.x) pos = nx;
    }
    const m = pos.x - st.x;
    if (ok && Math.abs(m - seg.m) <= Math.max(25, seg.m * 0.12)) {
      out.push({ from: st.x, to: pos.x, sec: at(tr.d, tr.el, pos.x) - at(tr.d, tr.el, st.x) });
      i = Math.max(i, pos.i);
    }
  }
  return out;
}

export function weekStart(t) {
  const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime();
}
// Whole weeks in a row with an activity. This week counts once you have moved in it,
// and does not break the run before that.
export function streak(times, now = Date.now()) {
  const wk = new Set(times.map(weekStart)), back = t => { const d = new Date(t); d.setDate(d.getDate() - 7); return d.getTime(); };
  let w = weekStart(now), n = 0;
  if (!wk.has(w)) w = back(w);
  while (wk.has(w)) { n++; w = back(w); }
  return n;
}

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export function toGPX(a) {
  const segs = []; let cur = null;
  for (const p of a.pts) { if (p.seg !== cur) { segs.push([]); cur = p.seg; } segs.at(-1).push(p); }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Fieldline" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><time>${new Date(a.start).toISOString()}</time></metadata>\n<trk><name>${esc(a.title)}</name><type>${esc(a.sport)}</type>\n${segs.map(s => `<trkseg>\n${s.map(p => `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${p.ele != null ? `<ele>${p.ele.toFixed(1)}</ele>` : ''}<time>${new Date(p.t).toISOString()}</time></trkpt>`).join('\n')}\n</trkseg>`).join('\n')}\n</trk>\n</gpx>\n`;
}
export function fromGPX(text, Parser = globalThis.DOMParser) {
  const x = new Parser().parseFromString(text, 'text/xml');
  if (x.getElementsByTagName('parsererror').length) throw Error('This file is not valid GPX.');
  const pts = []; let seg = 0, last = null;
  for (const s of x.getElementsByTagName('trkseg')) {
    for (const n of s.getElementsByTagName('trkpt')) {
      const g = k => n.getElementsByTagName(k)[0]?.textContent, t = Date.parse(g('time')), e = parseFloat(g('ele'));
      const p = { lat: +n.getAttribute('lat'), lon: +n.getAttribute('lon'), ele: isFinite(e) ? e : null, t, acc: 0, seg };
      if (!isFinite(t) || !isFinite(p.lat) || !isFinite(p.lon) || (last && t <= last.t)) continue;
      if (last && last.seg === seg && dist(last, p) < 3) continue;
      pts.push(last = p);
    }
    seg++;
  }
  if (pts.length < 2) throw Error('This file has no timed GPS track in it.');
  const trk = x.getElementsByTagName('trk')[0], ty = (trk?.getElementsByTagName('type')[0]?.textContent || '').toLowerCase();
  const sport = /rid|cycl|bik|^1$/.test(ty) ? 'ride' : /hik/.test(ty) ? 'hike' : /walk/.test(ty) ? 'walk' : 'run';
  return { pts, sport, title: trk?.getElementsByTagName('name')[0]?.textContent || 'Imported activity' };
}
