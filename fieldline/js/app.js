import * as E from './engine.js';
import { kv, live, acts } from './store.js';

const $ = (s, r = document) => r.querySelector(s), view = $('#view'), dlg = $('#dlg');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
let A = [], S, segs, routes, gear, page = 'log', leave = null, rec = null, sportF = 'all', month = null;

// ---------- formatting ----------
const U = () => S.miles ? 1609.344 : 1000, u = () => S.miles ? 'mi' : 'km';
const km = (m, n = 2) => (m / U()).toFixed(n), ht = m => m == null ? '–' : Math.round(S.miles ? m * 3.28084 : m) + (S.miles ? ' ft' : ' m');
const hms = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const rate = (v, sp) => !(v > 0.15) ? '–' : E.SPORTS[sp].pace ? hms(U() / v) : (v * 3600 / U()).toFixed(1);
const rateU = sp => E.SPORTS[sp].pace ? `/${u()}` : S.miles ? 'mph' : 'km/h', rateN = sp => E.SPORTS[sp].pace ? 'Pace' : 'Speed';
const day = (t, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(t).toLocaleDateString(undefined, o);
const stamp = t => `${day(t)}, ${new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
const autoTitle = (t, sp) => { const h = new Date(t).getHours(); return `${h < 5 ? 'Night' : h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : h < 22 ? 'Evening' : 'Night'} ${E.SPORTS[sp].name.toLowerCase()}`; };
const pick = (name, opts, cur) => `<div class="pick" role="group">${opts.map(([v, l]) => `<button type="button" data-${name}="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</div>`;
const sports = Object.entries(E.SPORTS).map(([k, v]) => [k, v.name]);
let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3800); }
const fail = e => { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'This phone is out of storage. Free some space and try again.' : e?.message || 'That did not work.'); };

function ask(html, on) {
  dlg.innerHTML = html; dlg.showModal();
  return new Promise(ok => {
    dlg.onclick = e => { const v = e.target.closest('[data-v]'); if (v) { ok({ v: v.dataset.v, f: Object.fromEntries([...dlg.querySelectorAll('[name]')].map(i => [i.name, i.type === 'checkbox' ? i.checked : i.value])) }); dlg.close(); } else on?.(e); };
    dlg.oncancel = () => ok({ v: null }); });
}
const sure = async (h, p, yes) => (await ask(`<h2>${h}</h2><p>${p}</p><div class="row"><button class="b" data-v="">Keep</button><button class="b go" data-v="y">${yes}</button></div>`)).v === 'y';

// ---------- pictures ----------
function thin(line, n) { const k = Math.max(1, line.length / n), o = []; for (let i = 0; i < line.length; i += k) o.push(line[Math.floor(i)]); if (line.length) o.push(line.at(-1)); return o; }
function thumb(line) {
  if (!line?.length) return '<svg class="th" viewBox="0 0 100 100" aria-hidden="true"></svg>';
  const c = Math.cos(line[0][0] * Math.PI / 180), xs = line.map(p => p[1] * c), ys = line.map(p => -p[0]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, k = 76 / Math.max(w, h, 1e-6);
  return `<svg class="th" viewBox="0 0 100 100" aria-hidden="true"><polyline points="${xs.map((x, i) => `${(50 + (x - x0 - w / 2) * k).toFixed(1)},${(50 + (ys[i] - y0 - h / 2) * k).toFixed(1)}`).join(' ')}"/></svg>`;
}
const hill = (() => { let o = ''; for (let r = 1; r < 13; r++) { let d = ''; for (let a = 0; a <= 60; a++) { const t = a / 60 * 2 * Math.PI, q = r * 17 * (1 + .16 * Math.sin(3 * t + r * .25) + .1 * Math.cos(5 * t - r * .2)); d += `${a ? 'L' : 'M'}${(310 + q * 1.5 * Math.cos(t)).toFixed(1)} ${(70 + q * Math.sin(t)).toFixed(1)}`; } o += `<path d="${d}Z"/>`; } return `<svg class="hill" viewBox="0 0 400 220" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">${o}</svg>`; })();

function makeMap(el, opt = {}) {
  const m = L.map(el, { zoomControl: false, preferCanvas: true, ...opt }); m.attributionControl.setPrefix(false);
  if (S.tiles) L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
  return m;
}
const ROUTE = '#c2185b';
const parts = pts => { const o = []; let s = null; for (const p of pts) { if (p.seg !== s) { o.push([]); s = p.seg; } o.at(-1).push([p.lat, p.lon]); } return o; };
const dot = (ll, c) => L.circleMarker(ll, { radius: 7, color: '#fff', weight: 3, fillColor: c, fillOpacity: 1 });
const fit = (m, line) => m.fitBounds(L.latLngBounds(line).pad(0.12), { animate: false, maxZoom: 17 });

// One line over distance, with a scrubber that also moves a dot along the map.
function lineChart(el, xs, ys, { fmt, invert, area, zero, label, onX }) {
  const W = el.clientWidth || 340, H = 170, l = 50, b = 24, t = 10;
  let lo = Math.min(...ys), hi = Math.max(...ys); if (zero) lo = 0; if (hi - lo < 1e-9) hi = lo + 1;
  const X = x => l + x / xs.at(-1) * (W - l - 8), Y = y => { const f = (y - lo) / (hi - lo); return t + (invert ? f : 1 - f) * (H - t - b); };
  const d = xs.map((x, i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(ys[i]).toFixed(1)}`).join('');
  el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.setAttribute('height', H);
  el.innerHTML = [lo, (lo + hi) / 2, hi].map(v => `<line class="g" x1="${l}" x2="${W - 8}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${l - 7}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('')
    + (area ? `<path class="a" d="${d}L${X(xs.at(-1))} ${H - b}L${l} ${H - b}Z"/>` : '') + `<path class="l" d="${d}"/>`
    + `<text x="${l}" y="${H - 5}">0</text><text x="${W - 8}" y="${H - 5}" text-anchor="end">${km(xs.at(-1), 1)} ${u()}</text><line class="x" y1="${t}" y2="${H - b}" visibility="hidden"/>`;
  const read = el.nextElementSibling, rest = read.textContent;
  el.onpointermove = el.onpointerdown = e => {
    const x = Math.max(0, Math.min(1, (e.clientX - el.getBoundingClientRect().left - l) / (W - l - 8))) * xs.at(-1), c = $('.x', el);
    c.setAttribute('x1', X(x)); c.setAttribute('x2', X(x)); c.setAttribute('visibility', 'visible');
    read.textContent = `${km(x)} ${u()}: ${label(E.at(xs, ys, x))}`; onX?.(x); };
  el.onpointerleave = () => { $('.x', el).setAttribute('visibility', 'hidden'); read.textContent = rest; onX?.(null); };
}

// ---------- pages ----------
const ICON = { log: '<path d="M4 6h16M4 12h16M4 18h10"/>', map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14"/>', progress: '<path d="M5 20v-7M12 20V5M19 20v-10"/>', you: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 15-5 16 0"/>' };
function tabs() {
  const T = [['log', 'Log'], ['map', 'Map'], ['record', 'Start'], ['progress', 'Progress'], ['you', 'You']];
  $('#tabs').style.display = rec || page === 'record' ? 'none' : '';
  $('#tabs').innerHTML = T.map(([k, n]) => k === 'record' ? `<button class="rec" data-go="record">${n}</button>` : `<button data-go="${k}" ${page === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>${n}</button>`).join('');
}
const PAGES = { log, map: mapPage, record: recordPage, progress, you, a: detail, seg: segPage };
async function go(p, arg) {
  leave?.(); leave = null; page = p; view.scrollTop = 0; view.onclick = null; view.onchange = null; tabs();
  try { await PAGES[p](arg); } catch (e) { fail(e); }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go, b.dataset.id); });

const card = a => `<button class="act" data-go="a" data-id="${esc(a.id)}">${thumb(a.line)}<div><small>${E.SPORTS[a.sport].name}, ${stamp(a.start)}</small><h3>${esc(a.title)}</h3><div class="nums"><b>${km(a.m)}<small> ${u()}</small></b><b>${hms(a.moving)}</b><b>${rate(a.speed, a.sport)}<small> ${rateU(a.sport)}</small></b></div></div></button>`;
const thisWeek = sp => A.filter(a => a.start >= E.weekStart(Date.now()) && (sp === 'all' || a.sport === sp));
function goalBox() {
  const g = S.goal, m = thisWeek(g.sport).reduce((s, a) => s + a.m, 0), left = g.m - m, st = E.streak(A.map(a => a.start));
  return `<div class="goal"><div class="fig">${km(m, 1)}<span>of ${km(g.m, 0)} ${u()}</span></div><div class="bar"><i style="width:${Math.min(100, m / g.m * 100)}%"></i></div><small>${left > 0 ? `${km(left, 1)} ${u()} to go this week` : 'Weekly goal reached'}${st > 1 ? `. ${st} weeks in a row` : ''}</small></div>`;
}
function log() {
  view.innerHTML = `<div class="top">${hill}<h1>This week</h1>${goalBox()}</div>` + (A.length ? A.slice(0, 60).map(card).join('') + (A.length > 60 ? '<div class="empty"><button class="b" id="more">Show all</button></div>' : '')
    : `<div class="empty"><h2>No activities yet</h2><p>Press Start and go outside. Fieldline records your route from the phone's GPS and keeps it here, on this phone.</p><p>Already have a history? Bring in GPX files from another app.</p><div class="row"><button class="b go" data-go="record">Start</button><button class="b" id="imp">Import GPX</button></div></div>`);
  const i = $('#imp'); if (i) i.onclick = importGPX;
  const m = $('#more'); if (m) m.onclick = () => { m.parentNode.remove(); view.insertAdjacentHTML('beforeend', A.slice(60).map(card).join('')); };
}

async function detail(id) {
  const a = A.find(x => x.id === id); if (!a) return go('log');
  const pts = await acts.pts(id), tr = E.track(pts, a.sport, a.autoPause), ele = E.elevation(pts, tr.d), sp = E.splits(tr, U(), ele);
  if (page !== 'a') return;
  const vs = sp.map(s => s.m / (s.sec || 1)), best = Math.max(...vs), prs = a.efforts.filter(e => record(a.sport, e.name)?.id === a.id);
  const gn = gear.find(g => g.id === a.gear)?.name;
  view.innerHTML = `<div style="position:relative"><div class="map"></div><button class="back" data-go="log" aria-label="Back to log">←</button></div>
  <section style="border:0"><small>${E.SPORTS[a.sport].name}, ${stamp(a.start)}${gn ? `, ${esc(gn)}` : ''}</small><h1>${esc(a.title)}</h1>${a.notes ? `<p>${esc(a.notes)}</p>` : ''}
  <div class="grid"><div><b>${km(a.m)}</b><small>${u()}</small></div><div><b>${hms(a.moving)}</b><small>Moving time</small></div><div><b>${rate(a.speed, a.sport)}</b><small>${rateN(a.sport)} ${rateU(a.sport)}</small></div>
  <div><b>${hms(a.elapsed)}</b><small>Elapsed</small></div><div><b>${ht(a.gain)}</b><small>Climb</small></div><div><b>${a.kcal}</b><small>kcal, estimated</small></div></div>
  ${a.gaps ? `<p class="st warn">GPS dropped out ${a.gaps === 1 ? 'once' : a.gaps + ' times'}. About ${km(a.gapM)} ${u()} is a straight-line guess.</p>` : ''}
  <div class="row"><button class="b" id="edit">Edit</button><button class="b" id="gpx">Export GPX</button></div></section>
  <section><h2>${rateN(a.sport)}</h2><svg class="ch" id="c1" role="img" aria-label="${rateN(a.sport)} over distance"></svg><div class="read">Slide along the chart to read it</div>${ele ? `<h2>Elevation</h2><svg class="ch" id="c2" role="img" aria-label="Elevation over distance"></svg><div class="read">${ht(ele.min)} lowest, ${ht(ele.max)} highest</div>` : ''}</section>
  <section><h2>Splits</h2><div class="tr"><small>${u()}</small><span></span><small style="text-align:right">${rateU(a.sport)}</small><small style="text-align:right">Climb</small></div>${sp.map((s, i) => `<div class="tr"><span>${s.full ? s.n : km(s.m)}</span><i style="width:${Math.max(4, vs[i] / best * 100)}%"></i><span>${rate(vs[i], a.sport)}</span><span>${s.climb == null ? '–' : ht(s.climb)}</span></div>`).join('')}</section>
  ${a.efforts.length ? `<section><h2>Best efforts</h2>${a.efforts.map(e => `<div class="li"><span>${e.name}${prs.includes(e) ? '<small>Your fastest</small>' : ''}</span><b>${hms(e.sec)}</b></div>`).join('')}</section>` : ''}
  <section><h2>Segments</h2>${a.segs.length ? a.segs.map(s => { const g = segs.find(x => x.id === s.id); if (!g) return ''; const all = ranks(g.id), r = all.findIndex(x => x.a === a && x.sec === s.sec) + 1; return `<button class="li" data-go="seg" data-id="${g.id}"><span>${esc(g.name)}<small>${km(g.m)} ${u()}, ${r === 1 ? 'your fastest' : `${r} of ${all.length}`}</small></span><b>${hms(s.sec)}</b></button>`; }).join('') : '<p>Pick a stretch of this route, such as a climb or a bridge, and Fieldline times you on it every time you pass.</p>'}<div class="row"><button class="b" id="mkseg">Create segment</button><button class="b" id="mkrt">Save as route</button></div></section>`;
  const m = makeMap($('.map', view), { scrollWheelZoom: false }), ln = pts.map(p => [p.lat, p.lon]); leave = () => m.remove();
  L.polyline(parts(pts), { color: '#fff', weight: 8, opacity: .85 }).addTo(m); L.polyline(parts(pts), { color: ROUTE, weight: 4 }).addTo(m);
  fit(m, ln); dot(ln[0], '#12382f').addTo(m); dot(ln.at(-1), ROUTE).addTo(m);
  const la = pts.map(p => p.lat), lo = pts.map(p => p.lon), pos = x => [E.at(tr.d, la, x), E.at(tr.d, lo, x)];
  let cur; const onX = x => { if (x == null) { cur?.remove(); cur = null; } else (cur ||= dot(pos(x), '#10261f').addTo(m)).setLatLng(pos(x)); };
  // Speed over a sliding window, so one noisy second does not draw a spike.
  const total = tr.d.at(-1), n = Math.min(160, Math.max(20, Math.round(total / 25))), w = Math.max(60, total / 60), xs = [], ys = [];
  for (let i = 0; i <= n; i++) { const x = total * i / n, p = Math.max(0, x - w), q = Math.min(total, x + w), dt = E.at(tr.d, tr.mv, q) - E.at(tr.d, tr.mv, p); xs.push(x); ys.push(dt ? (q - p) / dt : 0); }
  const P = E.SPORTS[a.sport].pace, floor = a.speed * .4, yv = ys.map(v => P ? U() / Math.max(v, floor) : v * 3600 / U());
  lineChart($('#c1'), xs, yv, { fmt: v => P ? hms(v) : v.toFixed(0), invert: P, label: v => `${P ? hms(v) : v.toFixed(1)} ${rateU(a.sport)}`, onX });
  if (ele) lineChart($('#c2'), tr.d, ele.e, { fmt: v => Math.round(S.miles ? v * 3.28084 : v), area: 1, label: ht, onX });
  $('#edit').onclick = () => edit(a);
  $('#gpx').onclick = () => give(`${a.title.replace(/[^\p{L}\p{N}]+/gu, '-')}.gpx`, E.toGPX({ ...a, pts }), 'application/gpx+xml');
  $('#mkrt').onclick = async () => { const r = await ask(`<h2>Save as route</h2><label>Name<input name="name" value="${esc(a.title)}" maxlength="80"></label><div class="row"><button class="b" data-v="">Cancel</button><button class="b go" data-v="y">Save</button></div>`); if (r.v) { await addRoute(r.f.name, thin(ln, 400), a.m); toast('Route saved. Choose it when you press Start.'); } };
  $('#mkseg').onclick = () => cutter(a, pts, tr, m, pos);
}

function cutter(a, pts, tr, m, pos) {
  const T = tr.d.at(-1), box = $('#mkseg').closest('section');
  if (T < 200) return toast('This activity is too short to hold a segment.');
  box.innerHTML = `<h2>New segment</h2><p>Set the start and the finish. The dark line on the map is your segment.</p><label>Start<input type="range" id="s0" min="0" max="1000" value="300"></label><label>Finish<input type="range" id="s1" min="0" max="1000" value="600"></label><p id="sl"></p><label>Name<input id="sn" maxlength="80" placeholder="River bridge climb"></label><div class="row"><button class="b" id="sx">Cancel</button><button class="b go" id="sok">Create</button></div>`;
  const hl = L.polyline([], { color: '#10261f', weight: 7 }).addTo(m), ends = () => [$('#s0').value * T / 1000, $('#s1').value * T / 1000];
  const jumps = pts.flatMap((p, i) => i && p.seg !== pts[i - 1].seg && E.dist(p, pts[i - 1]) > 30 ? [tr.d[i]] : []);
  const draw = () => { const [x, y] = ends(), cut = jumps.some(j => j > x && j < y), ok = y - x >= 100 && !cut; hl.setLatLngs(ok ? E.cutSegment(pts, tr, x, y).line : []); $('#sl').textContent = ok ? `${km(y - x)} ${u()} long` : cut ? 'You moved while paused in this stretch. Choose one without the gap.' : 'A segment needs at least 100 m, with the finish after the start.'; $('#sok').disabled = !ok; };
  $('#s0').oninput = $('#s1').oninput = draw; draw(); view.scrollTop = 0; box.previousElementSibling && view.children[0].after(box); fit(m, pts.map(p => [p.lat, p.lon]));
  $('#sx').onclick = () => go('a', a.id);
  $('#sok').onclick = async () => { try {
    const [x, y] = ends(), g = { id: uid(), name: $('#sn').value.trim() || 'Unnamed segment', sport: a.sport, ...E.cutSegment(pts, tr, x, y) };
    $('#sok').disabled = true; segs.push(g); await kv.set('segs', segs);
    for (const b of A) if (b.sport === g.sport) { const p = b === a ? pts : await acts.pts(b.id), h = E.matchSegment(g, p, E.track(p, b.sport, b.autoPause)); if (h.length) { b.segs.push(...h.map(q => ({ id: g.id, ...q }))); await acts.save(b); } }
    go('seg', g.id);
  } catch (e) { fail(e); } };
}
const ranks = id => A.flatMap(a => a.segs.filter(s => s.id === id).map(s => ({ a, sec: s.sec }))).sort((x, y) => x.sec - y.sec);

function segPage(id) {
  const g = segs.find(x => x.id === id); if (!g) return go('map');
  const r = ranks(id);
  view.innerHTML = `<div style="position:relative"><div class="map"></div><button class="back" data-go="map" aria-label="Back to map">←</button></div><section style="border:0"><small>${E.SPORTS[g.sport].name} segment</small><h1>${esc(g.name)}</h1><div class="grid"><div><b>${km(g.m)}</b><small>${u()}</small></div><div><b>${r.length ? hms(r[0].sec) : '–'}</b><small>Your fastest</small></div><div><b>${r.length}</b><small>${r.length === 1 ? 'Effort' : 'Efforts'}</small></div></div></section>
  <section><h2>Your efforts</h2>${r.map((x, i) => `<button class="li" data-go="a" data-id="${esc(x.a.id)}"><span>${i + 1}. ${day(x.a.start, { day: 'numeric', month: 'short', year: 'numeric' })}<small>${rate(g.m / x.sec, g.sport)} ${rateU(g.sport)}${i ? `, ${hms(x.sec - r[0].sec)} behind` : ''}</small></span><b>${hms(x.sec)}</b></button>`).join('') || '<p>No activity covers this segment yet.</p>'}<button class="del" id="ds">Delete segment</button></section>`;
  const m = makeMap($('.map', view), { scrollWheelZoom: false }); leave = () => m.remove();
  L.polyline(g.line, { color: ROUTE, weight: 6 }).addTo(m); dot(g.line[0], '#12382f').addTo(m); dot(g.line.at(-1), ROUTE).addTo(m); fit(m, g.line);
  $('#ds').onclick = async () => { if (!await sure('Delete this segment?', 'Its times go too. Your activities stay.', 'Delete')) return;
    segs = segs.filter(x => x !== g); await kv.set('segs', segs); for (const a of A) if (a.segs.some(s => s.id === id)) { a.segs = a.segs.filter(s => s.id !== id); await acts.save(a); } go('map'); };
}

async function addRoute(name, line, m) { routes.push({ id: uid(), name: name.trim() || 'Unnamed route', line, m }); await kv.set('routes', routes); }
function mapPage() {
  view.innerHTML = `<div style="position:relative"><div class="map" style="height:56vh"></div></div><section style="border:0"><h1>Everywhere you've been</h1><p id="mi">${A.length ? `${A.length} ${A.length === 1 ? 'activity' : 'activities'}. The more often you use a path, the darker it gets.` : 'Your routes will build up here, darker where you go most.'}</p><div class="row" id="mb"><button class="b" id="draw">Draw a route</button></div></section>
  <section><h2>Routes</h2>${routes.map(r => `<div class="li"><span>${esc(r.name)}<small>${km(r.m)} ${u()}</small></span><button class="del" data-dr="${r.id}">Delete</button></div>`).join('') || '<p>Draw a route, or save one from an activity, then follow it while you record.</p>'}</section>
  <section><h2>Segments</h2>${segs.map(g => { const r = ranks(g.id); return `<button class="li" data-go="seg" data-id="${g.id}"><span>${esc(g.name)}<small>${E.SPORTS[g.sport].name}, ${km(g.m)} ${u()}, ${r.length} ${r.length === 1 ? 'effort' : 'efforts'}</small></span><b>${r.length ? hms(r[0].sec) : '–'}</b></button>`; }).join('') || '<p>Create a segment from any activity to race yourself over it.</p>'}</section>`;
  const m = makeMap($('.map', view)); leave = () => m.remove();
  for (const a of A) L.polyline(a.line, { color: ROUTE, weight: 4, opacity: .35 }).addTo(m);
  if (A.length) fit(m, A[0].line); else { m.setView([48.86, 2.35], 4); navigator.geolocation?.getCurrentPosition(p => page === 'map' && m.setView([p.coords.latitude, p.coords.longitude], 14), () => {}); }
  view.onclick = async e => { const b = e.target.closest('[data-dr]'); if (b && await sure('Delete this route?', 'Activities that followed it stay.', 'Delete')) { routes = routes.filter(r => r.id !== b.dataset.dr); await kv.set('routes', routes); go('map'); } };
  $('#draw').onclick = () => {
    const pl = [], ln = L.polyline([], { color: '#10261f', weight: 5 }).addTo(m); let ds = [];
    const len = () => pl.reduce((s, p, i) => i ? s + E.dist({ lat: pl[i - 1][0], lon: pl[i - 1][1] }, { lat: p[0], lon: p[1] }) : 0, 0);
    const upd = () => { ln.setLatLngs(pl); ds.forEach(d => d.remove()); ds = pl.map(p => dot(p, '#10261f').addTo(m)); $('#mi').textContent = pl.length ? `${km(len())} ${u()}. Points are joined by straight lines, so add one at each bend.` : 'Tap the map to place points.'; $('#rs').disabled = pl.length < 2; };
    $('#mb').innerHTML = '<button class="b" id="rx">Cancel</button><button class="b" id="ru">Undo</button><button class="b go" id="rs">Save</button>'; upd();
    m.on('click', e => { pl.push([e.latlng.lat, e.latlng.lng]); upd(); });
    $('#rx').onclick = () => go('map'); $('#ru').onclick = () => { pl.pop(); upd(); };
    $('#rs').onclick = async () => { const r = await ask('<h2>Save route</h2><label>Name<input name="name" maxlength="80"></label><div class="row"><button class="b" data-v="">Cancel</button><button class="b go" data-v="y">Save</button></div>'); if (r.v) { await addRoute(r.f.name, pl, len()); go('map'); } };
  };
}

const record = (sp, name) => A.reduce((b, a) => { if (a.sport !== sp) return b; const e = a.efforts.find(x => x.name === name); return e && (!b || e.sec < b.sec) ? { sec: e.sec, id: a.id, start: a.start } : b; }, null);
function progress() {
  const L1 = A.filter(a => sportF === 'all' || a.sport === sportF), wk = [], now = E.weekStart(Date.now());
  for (let i = 11; i >= 0; i--) { const s = new Date(now); s.setDate(s.getDate() - 7 * i); const e = new Date(s); e.setDate(e.getDate() + 7); const l = L1.filter(a => a.start >= +s && a.start < +e); wk.push({ s: +s, m: l.reduce((q, a) => q + a.m, 0), t: l.reduce((q, a) => q + a.moving, 0), n: l.length }); }
  month ||= new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const y = month.getFullYear(), mo = month.getMonth(), days = new Date(y, mo + 1, 0).getDate(), on = new Set(L1.filter(a => { const d = new Date(a.start); return d.getFullYear() === y && d.getMonth() === mo; }).map(a => new Date(a.start).getDate()));
  const td = new Date(), yr = L1.filter(a => new Date(a.start).getFullYear() === td.getFullYear()), sum = (l, k) => l.reduce((s, a) => s + (a[k] || 0), 0);
  const rs = sportF === 'all' ? 'run' : sportF, defs = rs === 'ride' ? E.EFFORTS.ride : E.EFFORTS.foot;
  view.innerHTML = `<div class="top">${hill}<h1>Progress</h1>${goalBox()}<button class="b" id="goal" style="margin-top:14px;background:#ffffff24;color:#fff">Change goal</button></div>
  <section style="border:0">${pick('sp', [['all', 'All'], ...sports], sportF)}<h2>Distance by week</h2><svg class="ch" id="wk" role="img" aria-label="Distance in each of the last 12 weeks"></svg><div class="read"></div></section>
  <section><div style="display:flex;justify-content:space-between;align-items:center"><button class="b" data-mo="-1" aria-label="Previous month">←</button><h2>${month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2><button class="b" data-mo="1" aria-label="Next month">→</button></div>
  <div class="cal">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<small>${d}</small>`).join('')}${'<span></span>'.repeat((new Date(y, mo, 1).getDay() + 6) % 7)}${Array.from({ length: days }, (_, i) => `<span class="${on.has(i + 1) ? 'on' : ''} ${td.getFullYear() === y && td.getMonth() === mo && td.getDate() === i + 1 ? 'today' : ''}">${i + 1}</span>`).join('')}</div></section>
  <section><h2>${E.SPORTS[rs].name} records</h2>${defs.map(([n]) => { const r = record(rs, n); return r ? `<button class="li" data-go="a" data-id="${esc(r.id)}"><span>${n}<small>${day(r.start, { day: 'numeric', month: 'short', year: 'numeric' })}</small></span><b>${hms(r.sec)}</b></button>` : `<div class="li"><span>${n}</span><b>–</b></div>`; }).join('')}</section>
  <section><h2>Totals</h2>${[[String(td.getFullYear()), yr], ['All time', L1]].map(([n, l]) => `<h3>${n}</h3><div class="grid"><div><b>${km(sum(l, 'm'), 0)}</b><small>${u()}</small></div><div><b>${(sum(l, 'moving') / 3600).toFixed(1)}</b><small>Hours</small></div><div><b>${ht(sum(l, 'gain'))}</b><small>Climb, ${l.length} ${l.length === 1 ? 'activity' : 'activities'}</small></div></div>`).join('')}</section>`;
  const el = $('#wk'), rd = el.nextElementSibling, W = el.clientWidth || 340, H = 170, hi = Math.max(...wk.map(w => w.m), U()), bw = (W - 4) / 12;
  const say = i => { const w = wk[i]; rd.textContent = `Week of ${day(w.s, { day: 'numeric', month: 'short' })}: ${km(w.m, 1)} ${u()}, ${hms(w.t)}, ${w.n} ${w.n === 1 ? 'activity' : 'activities'}`; el.querySelectorAll('rect').forEach((r, j) => r.classList.toggle('on', j === i)); };
  el.setAttribute('viewBox', `0 0 ${W} ${H}`); el.setAttribute('height', H);
  el.innerHTML = `<line class="g" x1="0" x2="${W}" y1="146" y2="146"/>` + wk.map((w, i) => { const h = w.m / hi * 122; return `<rect class="v" x="${i * bw + bw * .2}" y="${146 - h}" width="${bw * .6}" height="${h}" rx="${Math.min(4, h / 2)}"/>${w.m === hi && w.m ? `<text x="${Math.max(18, Math.min(W - 18, (i + .5) * bw))}" y="${138 - h}" text-anchor="middle">${km(w.m, 1)}</text>` : ''}`; }).join('') + `<text x="0" y="165">${day(wk[0].s, { day: 'numeric', month: 'short' })}</text><text x="${W}" y="165" text-anchor="end">This week</text>`;
  el.onpointerdown = el.onpointermove = e => say(Math.max(0, Math.min(11, Math.floor((e.clientX - el.getBoundingClientRect().left) / bw)))); say(11);
  view.onclick = e => { const s = e.target.closest('[data-sp]'), q = e.target.closest('[data-mo]'), top = view.scrollTop; if (s) sportF = s.dataset.sp; else if (q) month = new Date(y, mo + +q.dataset.mo, 1); else return; progress(); view.scrollTop = top; };
  $('#goal').onclick = async () => { const r = await ask(`<h2>Weekly goal</h2><label>Distance in ${u()}<input name="m" type="number" inputmode="decimal" min="1" value="${+km(S.goal.m, 1)}"></label><label>Counts<select name="sport">${[['all', 'Every sport'], ...sports].map(([k, n]) => `<option value="${k}" ${S.goal.sport === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label><div class="row"><button class="b" data-v="">Cancel</button><button class="b go" data-v="y">Save</button></div>`);
    if (r.v && +r.f.m > 0) { S.goal = { m: r.f.m * U(), sport: r.f.sport }; await kv.set('settings', S); progress(); } };
}

function you() {
  view.innerHTML = `<div class="top">${hill}<h1>You</h1><p style="margin-top:8px">${A.length} ${A.length === 1 ? 'activity' : 'activities'}, stored only on this phone</p></div>
  <section style="border:0"><h2>Gear</h2>${gear.map(g => { const l = A.filter(a => a.gear === g.id), m = l.reduce((s, a) => s + a.m, 0); return `<div class="li"><span>${esc(g.name)}<small>${km(m, 0)} ${u()} in ${l.length} ${l.length === 1 ? 'activity' : 'activities'}${g.limit ? (m >= g.limit ? '. Due for replacement' : `, replace at ${km(g.limit, 0)} ${u()}`) : ''}</small></span><button class="del" data-dg="${g.id}">Remove</button></div>`; }).join('') || '<p>Add shoes or a bike to track how far they have gone.</p>'}<button class="b" id="ag">Add gear</button></section>
  <section><h2>Settings</h2><label class="ck"><input type="checkbox" data-k="miles" ${S.miles ? 'checked' : ''}>Use miles and feet</label>
  <label class="ck"><input type="checkbox" data-k="autoPause" ${S.autoPause ? 'checked' : ''}><span>Auto-pause<small>Leaves stops out of moving time</small></span></label>
  <label class="ck"><input type="checkbox" data-k="voice" ${S.voice ? 'checked' : ''}><span>Spoken splits<small>Reads out every ${S.miles ? 'mile' : 'kilometre'}</small></span></label>
  <label class="ck"><input type="checkbox" data-k="tiles" ${S.tiles ? 'checked' : ''}><span>Street map<small>Loads map images from OpenStreetMap, which can see the area you view. Your route is never sent.</small></span></label>
  <label>Weight in kg, for the calorie estimate<input type="number" inputmode="decimal" data-k="kg" min="30" max="250" value="${S.kg}"></label></section>
  <section><h2>Your data</h2><p>If you lose the phone or clear this site's data, your history goes with it. Save a backup now and then.</p><div class="row"><button class="b" id="bk">Save backup</button><button class="b" id="rb">Restore</button></div><button class="b big" id="imp">Import GPX files</button><small id="per"></small></section>`;
  view.onchange = async e => { const k = e.target.dataset.k; if (!k) return; if (k === 'kg') { const v = +e.target.value; if (!(v >= 30 && v <= 250)) return toast('Enter a weight between 30 and 250 kg.'); S.kg = v; } else S[k] = e.target.checked; await kv.set('settings', S); if (k === 'miles') you(); };
  view.onclick = async e => { const b = e.target.closest('[data-dg]'); if (b && await sure('Remove this gear?', 'Your activities stay.', 'Remove')) { gear = gear.filter(g => g.id !== b.dataset.dg); await kv.set('gear', gear); you(); } };
  $('#ag').onclick = async () => { const r = await ask(`<h2>Add gear</h2><label>Name<input name="name" maxlength="60" placeholder="Blue trail shoes"></label><label>Replace after, in ${u()} (optional)<input name="limit" type="number" inputmode="numeric" min="0"></label><div class="row"><button class="b" data-v="">Cancel</button><button class="b go" data-v="y">Add</button></div>`); if (r.v && r.f.name.trim()) { gear.push({ id: uid(), name: r.f.name.trim(), limit: +r.f.limit * U() || 0 }); await kv.set('gear', gear); you(); } };
  $('#imp').onclick = importGPX;
  $('#bk').onclick = async () => { try { const all = []; for (const a of A) all.push({ ...a, pts: await acts.pts(a.id) }); const n = new Date(); give(`fieldline-backup-${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}.json`, JSON.stringify({ app: 'fieldline', v: 1, settings: S, segs, routes, gear, acts: all }), 'application/json'); } catch (e) { fail(e); } };
  $('#rb').onclick = () => files('.json,application/json', async ([f]) => { let b; try { b = JSON.parse(await f.text()); } catch {} if (b?.app !== 'fieldline' || !Array.isArray(b.acts)) throw Error('That is not a Fieldline backup.');
    const add = (x, y) => [...x, ...y.filter(q => !x.some(p => p.id === q.id))]; let n = 0;
    for (const { pts, ...a } of b.acts) if (E.SPORTS[a.sport] && !A.some(x => x.id === a.id)) { await acts.save(a, pts); n++; }
    segs = add(segs, b.segs || []); routes = add(routes, b.routes || []); gear = add(gear, b.gear || []); await kv.set('segs', segs); await kv.set('routes', routes); await kv.set('gear', gear);
    if (!A.length && b.settings) { S = { ...S, ...b.settings }; await kv.set('settings', S); }
    A = await acts.all(); toast(`${n} ${n === 1 ? 'activity' : 'activities'} restored.`); you(); });
  navigator.storage?.persisted?.().then(p => { const x = $('#per'); if (x) x.textContent = p ? 'This phone has agreed to keep your data.' : 'This phone may clear the data if it runs short of space. Adding Fieldline to your home screen helps.'; });
}

// ---------- files ----------
async function give(name, text, type) {
  const f = new File([text], name, { type });
  if (navigator.canShare?.({ files: [f] })) { try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
}
function files(accept, fn, multiple) { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = !!multiple; i.onchange = () => i.files.length && fn([...i.files]).catch(fail); i.click(); }
const importGPX = () => files('.gpx,application/gpx+xml,application/xml,text/xml', async fs => {
  let ok = 0, dup = 0, bad = 0, why = '';
  for (const f of fs) { try { const g = E.fromGPX(await f.text()); if (A.some(a => Math.abs(a.start - g.pts[0].t) < 1000)) { dup++; continue; } await store(g.pts, g.sport, { title: g.title }); ok++; } catch (e) { bad++; why = e.message; } }
  toast(`${ok} imported${dup ? `, ${dup} already here` : ''}${bad ? `, ${bad} skipped. ${why}` : '.'}`); go('log');
}, true);

async function store(pts, sport, x = {}, old) {
  const ap = old?.autoPause ?? S.autoPause, sum = E.summarise(pts, sport, { autoPause: ap, kg: S.kg, end: x.end ?? old?.end }), tr = E.track(pts, sport, ap);
  const a = { id: old?.id || uid(), start: pts[0].t, notes: '', gear: '', ...old, sport, autoPause: ap, title: x.title?.trim() || autoTitle(pts[0].t, sport), ...(x.notes != null && { notes: x.notes }), ...(x.gear != null && { gear: x.gear }), ...(x.end && { end: x.end }), ...sum,
    line: thin(pts.map(p => [+p.lat.toFixed(5), +p.lon.toFixed(5)]), 250), segs: segs.filter(g => g.sport === sport).flatMap(g => E.matchSegment(g, pts, tr).map(h => ({ id: g.id, ...h }))) };
  await acts.save(a, pts); A = await acts.all(); return a;
}
const form = (a, del) => `<label>Title<input name="title" maxlength="100" value="${esc(a.title)}"></label><label>Sport<select name="sport">${sports.map(([k, n]) => `<option value="${k}" ${a.sport === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${gear.length ? `<label>Gear<select name="gear"><option value="">None</option>${gear.map(g => `<option value="${g.id}" ${a.gear === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : ''}<label>Notes<textarea name="notes" rows="3" maxlength="2000">${esc(a.notes)}</textarea></label><div class="row"><button class="b" data-v="${del ? '' : 'back'}">${del ? 'Cancel' : 'Keep recording'}</button><button class="b go" data-v="y">Save</button></div><button class="del" data-v="del">${del ? 'Delete activity' : 'Discard activity'}</button>`;
async function edit(a) {
  const r = await ask(`<h2>Edit activity</h2>${form(a, true)}`);
  try {
    if (r.v === 'y') { await store(await acts.pts(a.id), r.f.sport, r.f, a); go('a', a.id); }
    if (r.v === 'del' && await sure('Delete this activity?', 'You cannot get it back.', 'Delete')) { await acts.del(a.id); A = await acts.all(); go('log'); }
  } catch (e) { fail(e); }
}

// ---------- recording ----------
let lock = null;
const awake = async on => { try { if (!on) { await lock?.release(); lock = null; } else if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; } };
const speak = t => { if (S.voice && 'speechSynthesis' in window) { const x = new SpeechSynthesisUtterance(t); x.lang = 'en'; speechSynthesis.speak(x); } };
const words = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return [h && `${h} hour${h > 1 ? 's' : ''}`, m && `${m} minute${m > 1 ? 's' : ''}`, s % 60 && `${s % 60} seconds`].filter(Boolean).join(' '); };

function recordPage() {
  let sport = S.last || 'run', fix = null, me = null, acc = null, rt = null;
  view.innerHTML = `<div class="live"><div class="st" id="gs">Looking for GPS. Stand where you can see the sky.</div><div class="wrap"><div class="map"></div><button class="back" data-go="log" aria-label="Back to log">←</button></div><div class="pan">${pick('sp', sports, sport)}${routes.length ? `<label style="margin:12px 0">Follow a route<select id="fr" style="background:#1d4a3f"><option value="">None</option>${routes.map(r => `<option value="${r.id}">${esc(r.name)} (${km(r.m, 1)} ${u()})</option>`).join('')}</select></label>` : ''}<small style="display:block;margin:12px 0">Keep this screen open while you move. Phones stop GPS for web apps when the screen locks.</small><button class="b go big" id="start">Start</button></div></div>`;
  const m = makeMap($('.map', view)); m.setView(A[0]?.line?.[0] || [48.86, 2.35], A.length ? 14 : 4);
  const draw = () => { rt?.remove(); const r = routes.find(x => x.id === $('#fr')?.value); if (r) { rt = L.polyline(r.line, { color: '#10261f', weight: 5, dashArray: '2 9' }).addTo(m); fit(m, r.line); } };
  if ($('#fr')) $('#fr').onchange = draw;
  view.onclick = e => { const b = e.target.closest('[data-sp]'); if (b) { sport = b.dataset.sp; view.querySelectorAll('[data-sp]').forEach(x => x.setAttribute('aria-pressed', x === b)); } };
  const stop = gps(p => { const c = p.coords, ll = [c.latitude, c.longitude], g = $('#gs'); g.className = 'st' + (c.accuracy > 35 ? ' warn' : ''); g.textContent = c.accuracy <= 12 ? `GPS ready, accurate to ${Math.round(c.accuracy)} m` : c.accuracy <= 35 ? `GPS found, accurate to ${Math.round(c.accuracy)} m. Waiting helps.` : `Weak GPS, ${Math.round(c.accuracy)} m. Move away from buildings.`;
    if (!fix && !$('#fr')?.value) m.setView(ll, 16); fix = p; me ? me.setLatLng(ll) : me = dot(ll, ROUTE).addTo(m); acc ? acc.setLatLng(ll).setRadius(c.accuracy) : acc = L.circle(ll, { radius: c.accuracy, stroke: false, fillColor: ROUTE, fillOpacity: .15 }).addTo(m); },
    msg => { const g = $('#gs'); g.className = 'st warn'; g.textContent = msg; });
  leave = () => { stop(); m.remove(); };
  $('#start').onclick = async () => { try { S.last = sport; await kv.set('settings', S); await live.clear(); const meta = { sport, start: Date.now(), route: $('#fr')?.value || '', autoPause: S.autoPause }; await kv.set('live', meta); speak(`${E.SPORTS[sport].name} started`); begin(meta, []); } catch (e) { fail(e); } };
}
function gps(ok, bad) {
  if (!navigator.geolocation || !isSecureContext) { bad('This browser cannot give GPS here. Open Fieldline over https.'); return () => {}; }
  const id = navigator.geolocation.watchPosition(ok, e => bad(e.code === 1 ? 'Location is blocked. Allow precise location for this app in your phone settings, then reopen it.' : 'GPS signal lost. Still trying.'), { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  return () => navigator.geolocation.clearWatch(id);
}

function begin(meta, pts, paused = false) {
  leave?.(); leave = null; page = 'live';
  const f = new E.Filter(meta.sport, pts.at(-1)), sp = E.SPORTS[meta.sport], route = routes.find(r => r.id === meta.route);
  let tr = E.track(pts, meta.sport, meta.autoPause), ele = null, seen = 0, lastFix = 0, follow = true, said = Math.floor((tr.d.at(-1) || 0) / U()), saidT = tr.mv.at(-1) || 0, broken = false, since = Date.now(), busy = false;
  rec = true; tabs(); awake(true);
  view.innerHTML = `<div class="live"><div class="st" id="gs">Waiting for GPS</div><div class="map"></div><div class="pan"><div class="main" id="t">0:00</div><small id="tl">Moving time</small><div class="grid"><div><b id="d">0.00</b><small>${u()}</small></div><div><b id="p">–</b><small>${rateN(meta.sport)} ${rateU(meta.sport)}</small></div><div><b id="av">–</b><small>Average</small></div></div><div class="row" id="ctl"></div></div></div>`;
  const m = makeMap($('.map', view)), ln = L.polyline(parts(pts), { color: ROUTE, weight: 5 }).addTo(m); let me = null;
  if (route) L.polyline(route.line, { color: '#10261f', weight: 5, dashArray: '2 9' }).addTo(m);
  m.setView(pts.length ? [pts.at(-1).lat, pts.at(-1).lon] : route?.line[0] || A[0]?.line?.[0] || [48.86, 2.35], pts.length || route || A.length ? 16 : 4);
  m.on('dragstart', () => { follow = false; setTimeout(() => follow = true, 15000); });
  const rl = route?.line.flatMap((p, i, l) => { if (!i) return [{ lat: p[0], lon: p[1] }]; const a = l[i - 1], n = Math.ceil(E.dist({ lat: a[0], lon: a[1] }, { lat: p[0], lon: p[1] }) / 20) || 1; return Array.from({ length: n }, (_, j) => ({ lat: a[0] + (p[0] - a[0]) * (j + 1) / n, lon: a[1] + (p[1] - a[1]) * (j + 1) / n })); });
  let status = '';
  const stop = gps(pos => {
    const c = pos.coords, now = Date.now(), t = Math.abs(now - pos.timestamp) < 10000 ? pos.timestamp : now, ll = [c.latitude, c.longitude];
    seen = c.accuracy; lastFix = now; status = '';
    me ? me.setLatLng(ll) : (me = dot(ll, ROUTE).addTo(m), m.setView(ll, 16)); if (follow) m.panTo(ll, { animate: false });
    if (rl && c.accuracy <= 35) { const off = Math.min(...rl.map(q => E.dist(q, { lat: ll[0], lon: ll[1] }))); if (off > 50 + c.accuracy) status = `Off route by ${Math.round(off)} m`; }
    if (paused) return;
    const p = f.push({ lat: c.latitude, lon: c.longitude, ele: c.altitude, t, acc: c.accuracy }); if (!p) return;
    pts.push(p); live.add(p).catch(() => { if (!broken) { broken = true; toast('Cannot save to storage. Do not close the app before you finish.'); } });
    tr = E.track(pts, meta.sport, meta.autoPause); ln.setLatLngs(parts(pts));
    const n = Math.floor(tr.d.at(-1) / U()); if (n > said) { const T = E.at(tr.d, tr.mv, n * U()); speak(`${n} ${S.miles ? 'mile' : 'kilometre'}${n > 1 ? 's' : ''}. Time ${words(T)}. Last ${S.miles ? 'mile' : 'kilometre'} ${words((T - saidT) / (n - said))}.`); said = n; saidT = T; navigator.vibrate?.(300); }
  }, x => status = x);
  const tick = () => {
    const now = Date.now(), last = pts.at(-1), idle = last && !paused ? (now - Math.max(last.t, since)) / 1000 : 0, M = tr.d.at(-1) || 0, auto = meta.autoPause && idle > 12;
    const mv = (tr.mv.at(-1) || 0) + (paused || auto || last?.seg !== f.seg ? 0 : Math.max(0, meta.autoPause ? Math.min(idle, 6) : idle));
    $('#t').textContent = hms(mv); $('#d').textContent = km(M); $('#av').textContent = rate(M / (mv || 1), meta.sport);
    let j = pts.length - 1; while (j > 0 && pts[j - 1].seg === last.seg && last.t - pts[j].t < 20000) j--;
    const dt = last ? (last.t - pts[j].t) / 1000 : 0; $('#p').textContent = paused || auto || dt < 5 ? '–' : rate((M - tr.d[j]) / dt, meta.sport);
    const lost = !lastFix || now - lastFix > 15000, g = $('#gs'); g.className = 'st' + ((lost || status || seen > 35) && !paused ? ' warn' : '');
    g.textContent = paused ? 'Paused' : status || (lost ? 'Waiting for GPS' : seen > 35 ? `Weak GPS, ${Math.round(seen)} m. Not recording until it improves.` : auto ? 'Auto-paused. Move to carry on.' : `${sp.verb}. GPS accurate to ${Math.round(seen)} m`);
  };
  const ctl = () => { $('#ctl').innerHTML = paused ? '<button class="b big" id="fin" style="width:auto">Finish</button><button class="b go big" id="res" style="width:auto">Resume</button>' : '<button class="b go big" id="pau">Pause</button>'; tick(); };
  const vis = () => { if (document.visibilityState === 'visible') awake(true); };
  document.addEventListener('visibilitychange', vis);
  const iv = setInterval(tick, 500), end = () => { clearInterval(iv); stop(); document.removeEventListener('visibilitychange', vis); awake(false); rec = null; };
  leave = () => { end(); m.remove(); };
  view.onclick = async e => {
    const id = e.target.closest('button')?.id;
    if (id === 'pau') { paused = true; meta.end = Date.now(); kv.set('live', meta).catch(fail); f.breakTrack(); speak('Paused'); ctl(); }
    if (id === 'res') { paused = false; since = Date.now(); speak('Resumed'); ctl(); }
    if (id === 'fin' && !busy) { busy = true; try {
      const enough = pts.length > 1 && tr.d.at(-1) >= 10, tmp = { title: autoTitle(meta.start, meta.sport), sport: meta.sport, notes: '', gear: '' };
      const r = enough ? await ask(`<h2>Save activity</h2>${form(tmp)}`) : await ask('<h2>Nothing to save yet</h2><p>GPS has not picked up any movement.</p><div class="row"><button class="b" data-v="back">Keep recording</button><button class="b go" data-v="del">Discard</button></div>');
      if (r.v === 'y') { const a = await store(pts, r.f.sport, { ...r.f, end: Math.max(meta.end || 0, pts.at(-1).t) }); await live.clear(); await go('a', a.id); if (!await kv.get('asked')) { kv.set('asked', 1); navigator.storage?.persist?.(); } }
      if (r.v === 'del' && (!enough || await sure('Discard this activity?', 'You cannot get it back.', 'Discard'))) { await live.clear(); go('log'); }
    } catch (x) { fail(x); } finally { busy = false; } }
  };
  ctl();
}

// ---------- start ----------
try {
  S = { miles: /^en-(US|LR)/.test(navigator.language), autoPause: true, voice: true, tiles: true, kg: 70, goal: { m: 20000, sport: 'all' }, last: 'run', ...await kv.get('settings', {}) };
  [segs, routes, gear, A] = [await kv.get('segs', []), await kv.get('routes', []), await kv.get('gear', []), await acts.all()];
  const meta = await kv.get('live');
  // The app was closed mid-activity: every point was already saved, so pick it up.
  if (meta) { begin(meta, await live.all(), true); toast('Your unfinished activity is safe. Resume or finish it.'); } else await go('log');
} catch (e) { view.innerHTML = '<div class="empty"><h2>Fieldline cannot open its storage</h2><p>Private browsing blocks it. Open the app in a normal window.</p></div>'; console.error(e); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
