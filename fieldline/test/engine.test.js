import test from 'node:test';
import assert from 'node:assert/strict';
import { Filter, track, summarise, splits, bestEfforts, cutSegment, matchSegment, streak, elevation } from '../js/engine.js';

let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const M = 1 / 111195, LAT = 48.85, LON = 2.35, C = Math.cos(LAT * Math.PI / 180);
const pt = (x, y, t, extra) => ({ lat: LAT + y * M, lon: LON + x * M / C, ele: null, t: t * 1000, acc: 5, seg: 0, ...extra });
// Phone error is correlated: it wanders rather than flickering.
function noise(sd) { let a = 0, b = 0; return () => [a = a * .95 + gauss() * sd * .31, b = b * .95 + gauss() * sd * .31]; }
function record(path, secs, sd, acc, sport = 'run') {
  const f = new Filter(sport), n = noise(sd), out = [];
  for (let t = 1; t <= secs; t++) { const [x, y] = path(t), [a, b] = n(); const p = f.push(pt(x + a, y + b, t, { acc })); if (p) out.push(p); }
  return out;
}

test('noisy 5 km run on a 400 m loop is within 3%', () => {
  const r = 400 / 2 / Math.PI, p = record(t => [r * Math.cos(t * 3 / r), r * Math.sin(t * 3 / r)], 1667, 3, 6);
  const m = summarise(p, 'run').m; console.log('  loop', m.toFixed(0), 'of 5001');
  assert.ok(Math.abs(m - 5001) < 150, m);
});
test('noisy straight 20 km ride is within 2%', () => {
  const m = summarise(record(t => [t * 7, 0], 2857, 4, 8, 'ride'), 'ride').m; console.log('  ride', m.toFixed(0), 'of 19999');
  assert.ok(Math.abs(m - 19999) < 400, m);
});
test('standing still for 10 minutes adds little distance or moving time', () => {
  const x = summarise(record(() => [0, 0], 600, 3, 8), 'run'); console.log('  still', x.m.toFixed(0), 'm', x.moving.toFixed(0), 's');
  assert.ok(x.m < 60 && x.moving < 60);
});
test('one wild fix is dropped; bad accuracy is dropped', () => {
  const f = new Filter('run'); f.push(pt(0, 0, 1)); f.push(pt(5, 0, 3));
  assert.equal(f.push(pt(900, 0, 4)), null);
  assert.equal(f.push(pt(12, 0, 5, { acc: 80 })), null);
  assert.ok(f.push(pt(16, 0, 6)));
});
test('manual pause adds no distance, and never improves a best effort', () => {
  const p = []; for (let i = 0; i <= 100; i++) p.push(pt(i * 10, 0, i * 4));
  for (let i = 1; i <= 100; i++) p.push(pt(1500 + i * 10, 0, 1000 + i * 4, { seg: 1 }));
  const t = track(p, 'run'); assert.ok(Math.abs(t.d.at(-1) - 1990) < 3);
  assert.ok(Math.abs(t.mv.at(-1) - 796) < 1);
  const mile = bestEfforts(t, 'run').find(e => e.name === '1 mile'); assert.ok(mile.sec > 1200, mile.sec);
});
test('splits add up, best effort finds the fast kilometre', () => {
  const p = []; let x = 0, t = 0; while (x < 3500) { p.push(pt(x, 0, t)); x += 10; t += x > 1000 && x <= 2000 ? 2.5 : 4; }
  const tr = track(p, 'run'), sp = splits(tr, 1000);
  assert.equal(sp.length, 4); assert.ok(Math.abs(sp[1].sec - 250) < 6);
  assert.ok(Math.abs(bestEfforts(tr, 'run')[1].sec - 250) < 4);
  assert.ok(Math.abs(sp.reduce((a, b) => a + b.sec, 0) - tr.mv.at(-1)) < .01);
});
test('segments: every lap found, reverse direction and parallel road ignored', () => {
  const box = (x0, off = 0) => { const L = 1200; x0 %= L; return x0 < 400 ? [x0, off] : x0 < 600 ? [400, x0 - 400 + off] : x0 < 1000 ? [1000 - x0, 200 + off] : [0, 1200 - x0 + off]; };
  const go = (f, n) => { const p = []; for (let i = 0; i < n; i++) p.push(pt(...f(i * 9), i * 3)); return p; };
  const a = go(box, 134), ta = track(a, 'run'), sg = cutSegment(a, ta, 50, 550);
  const three = go(box, 400), hits = matchSegment(sg, three, track(three, 'run'));
  console.log('  laps', JSON.stringify(hits), sg.m, sg.line.length);
  assert.equal(hits.length, 3); for (const h of hits) assert.ok(Math.abs(h.sec - 500 / 3) < 6, h.sec);
  const rev = [...three].reverse().map((p, i) => ({ ...p, t: i * 3000 }));
  assert.equal(matchSegment(sg, rev, track(rev, 'run')).length, 0);
  const off = go(x => box(x, 60), 400); assert.equal(matchSegment(sg, off, track(off, 'run')).length, 0);
});
test('noisy flat run shows little climb; a 50 m hill shows about 50', () => {
  const mk = h => { const n = noise(3); return Array.from({ length: 600 }, (_, i) => pt(i * 8, 0, i * 3, { ele: 100 + h(i) + n()[0] })); };
  const g = p => elevation(p, track(p, 'run').d).gain, flat = g(mk(() => 0)), hill = g(mk(i => 25 - 25 * Math.cos(i / 600 * 2 * Math.PI)));
  console.log('  climb flat', flat.toFixed(0), 'hill', hill.toFixed(0)); assert.ok(flat < 20, flat); assert.ok(Math.abs(hill - 50) < 15, hill);
});
test('weekly streak', () => {
  const now = new Date(2026, 5, 10).getTime(), w = 7 * 864e5;
  assert.equal(streak([now - w, now - 2 * w, now - 4 * w], now), 2); assert.equal(streak([now, now - w], now), 2); assert.equal(streak([], now), 0);
});
