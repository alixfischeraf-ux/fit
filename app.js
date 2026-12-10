// Fit – Web-App für Amazfit-/Apple-Health-Daten mit Supabase
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

/* ---------- Hilfsfunktionen ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ds = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => ds(new Date());
const pd = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return ds(d); };
const nf = (v, d = 0) => v == null || isNaN(v) ? '–' : Number(v).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d });
const hm = h => h == null ? '–' : `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const avg = a => { const v = a.filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const fmtDay = s => pd(s).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const rel = s => s === today() ? 'Heute' : s === daysAgo(1) ? 'Gestern' : fmtDay(s);

let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }

const ICON = {
  steps: '<path d="M7 18c-2 0-3-1.5-3-3.5S5 10 6.5 10 9 11.5 9 13.5 8.5 18 7 18zM17 14c-1.5 0-2-3.5-2-5.5S16 4 17.5 4 20 5.5 20 7.5 18.5 14 17 14z"/>',
  sleep: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  hrRest: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  hrAvg: '<path d="M3 12h4l2-4 4 8 2-4h6"/>',
  kcal: '<path d="M12 21c-4 0-6-2.7-6-6 0-4 4-6 4-11 3 2 8 6 8 11 0 3.3-2 6-6 6z"/>',
  dumbbell: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
};
const M = {
  steps: { n: 'Schritte', unit: '', f: v => nf(v) },
  sleep: { n: 'Schlaf', unit: '', f: hm },
  hrRest: { n: 'Ruhepuls', unit: 'bpm', f: v => nf(v) },
  hrAvg: { n: 'Ø Puls', unit: 'bpm', f: v => nf(v) },
  kcal: { n: 'Aktive kcal', unit: 'kcal', f: v => nf(v) },
};
const COL = { steps: 'steps', sleep: 'sleep', hr_rest: 'hrRest', hr_avg: 'hrAvg', kcal: 'kcal' };

/* ---------- Zustand ---------- */
const CFG = 'fit-config', CACHE = 'fit-cache';
// Deine Supabase-Verbindung. Der anon key ist öffentlich gedacht – geschützt wird über Login + Row Level Security.
const DEFAULT_CFG = {
  url: 'https://ysjsblyrrpvrphucpmjd.supabase.co',
  key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzanNibHlycnB2cnBodWNwbWpkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4OTYxODMsImV4cCI6MjExMjQ3MjE4M30.MicSM1fw2Bxtf_khwCdMjVlIf-nzVOj12SIvt9LoLx0',
};
let sb = null, user = null;
let state = { days: [], workouts: [], plans: [], synced: null };
let tab = 'heute', range = 30, metric = 'steps', draft = null, shownPlan = null;

function readJSON(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } }
function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

function show(view) { for (const v of ['setup', 'login', 'app']) $('#v-' + v).hidden = v !== view; }

/* ---------- Start ---------- */
async function boot() {
  const cfg = readJSON(CFG) || DEFAULT_CFG;
  if (!cfg) { show('setup'); return; }
  sb = createClient(cfg.url, cfg.key, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await sb.auth.getSession();
  user = data.session?.user ?? null;
  if (!user) { show('login'); return; }
  startApp(cfg);
}

$('#f-setup').onsubmit = e => {
  e.preventDefault();
  const url = $('#s-url').value.trim().replace(/\/+$/, ''), key = $('#s-key').value.trim();
  if (!/^https:\/\/.+/.test(url)) { toast('Die URL muss mit https:// beginnen'); return; }
  writeJSON(CFG, { url, key }); boot();
};
$('#f-login').onsubmit = async e => {
  e.preventDefault();
  $('#l-btn').disabled = true; $('#l-err').textContent = '';
  const { data, error } = await sb.auth.signInWithPassword({ email: $('#l-mail').value.trim(), password: $('#l-pw').value });
  $('#l-btn').disabled = false;
  if (error) { $('#l-err').textContent = error.message === 'Invalid login credentials' ? 'E-Mail oder Passwort stimmt nicht.' : error.message; return; }
  user = data.user; startApp(readJSON(CFG) || DEFAULT_CFG);
};
$('#l-reset').onclick = () => { localStorage.removeItem(CFG); show('setup'); };

function startApp(cfg) {
  show('app');
  $('#h-date').textContent = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
  $('#m-mail').textContent = user.email;
  $('#m-url').textContent = cfg.url.replace('https://', '');
  $('#m-endpoint').textContent = cfg.url + '/rest/v1/rpc/ingest';
  $('#m-key').textContent = cfg.key;
  const cached = readJSON(CACHE);
  if (cached) { state = cached; renderAll(); }
  $('#m-auto').checked = readJSON(AUTO) !== false;
  load().then(() => maybeAutoSync());
}

/* ---------- Daten laden ---------- */
async function load() {
  $('#refresh').classList.add('spin');
  try {
    const [d, w, p] = await Promise.all([
      sb.from('days').select('*').gte('date', daysAgo(120)).order('date', { ascending: false }),
      sb.from('workouts').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }).limit(300),
      sb.from('plans').select('*').order('created_at', { ascending: false }),
    ]);
    const err = d.error || w.error || p.error;
    if (err) throw err;
    state = {
      days: d.data.map(r => ({ date: r.date, steps: r.steps, kcal: r.kcal, hrRest: r.hr_rest, hrAvg: r.hr_avg, sleep: r.sleep == null ? null : Number(r.sleep), updated: r.updated_at })),
      workouts: w.data, plans: p.data, synced: new Date().toISOString(),
    };
    writeJSON(CACHE, state);
    renderAll();
  } catch (e) {
    if (e?.code === 'PGRST301' || /JWT/i.test(e?.message || '')) { await sb.auth.signOut(); show('login'); return; }
    toast(navigator.onLine ? 'Laden fehlgeschlagen' : 'Offline – zeige gespeicherte Daten');
  } finally { $('#refresh').classList.remove('spin'); }
}
/* ---------- Automatisch aktualisieren: Kurzbefehl beim Öffnen starten ---------- */
const AUTO = 'fit-auto', LAST_RUN = 'fit-last-run', STALE = 30 * 60 * 1000;
const SHORTCUT_URL = 'shortcuts://x-callback-url/run-shortcut?name=' + encodeURIComponent('Fit senden');
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
function lastUpdate() {
  const t = state.days.map(d => d.updated ? Date.parse(d.updated) : 0);
  return t.length ? Math.max(...t) : 0;
}
function runShortcut() {
  writeJSON(LAST_RUN, Date.now());
  toast('Hole neue Daten aus Health …');
  location.href = SHORTCUT_URL;
}
function maybeAutoSync() {
  if (!isIOS || readJSON(AUTO) === false) return;
  const now = Date.now(), lastRun = readJSON(LAST_RUN) || 0;
  if (now - lastUpdate() < STALE || now - lastRun < STALE) return; // Daten frisch oder gerade erst versucht
  runShortcut();
}
// Tippen auf ↻: auf dem iPhone neue Health-Daten holen, sonst nur neu laden
$('#refresh').onclick = () => (isIOS ? runShortcut() : load());
// Zurück in der App (z. B. nach dem Kurzbefehl): neu laden, kurz darauf noch einmal
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !user) return;
  const justRan = Date.now() - (readJSON(LAST_RUN) || 0) < 2 * 60 * 1000;
  load().then(() => { if (justRan) setTimeout(load, 2500); else maybeAutoSync(); });
});
$('#m-auto').onchange = e => { writeJSON(AUTO, e.target.checked); toast(e.target.checked ? 'Automatisch aktualisieren an' : 'Automatisch aktualisieren aus'); };

/* ---------- Tabs ---------- */
$('#tabbar').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  tab = b.dataset.t;
  for (const x of $('#tabbar').children) {
    if (x === b) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current');
  }
  for (const s of document.querySelectorAll('.tab')) s.hidden = s.id !== 't-' + tab;
  window.scrollTo(0, 0);
  if (tab === 'verlauf') drawChart();
};

function renderAll() { renderHeute(); renderVerlauf(); renderTraining(); renderPlans(); }

/* ---------- Heute ---------- */
function spark(key, color) {
  const pts = []; const map = new Map(state.days.map(d => [d.date, d[key]]));
  for (let i = 6; i >= 0; i--) pts.push(map.get(daysAgo(i)) ?? null);
  const v = pts.filter(x => x != null); if (v.length < 2) return '';
  const lo = Math.min(...v), hi = Math.max(...v), sp = hi - lo || 1;
  let path = '', started = false;
  pts.forEach((p, i) => { if (p == null) return; const x = 4 + i * (92 / 6), y = 30 - ((p - lo) / sp) * 26; path += (started ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); started = true; });
  return `<svg class="spark" viewBox="0 0 100 34" preserveAspectRatio="none" style="color:${color}"><path d="${path}" vector-effect="non-scaling-stroke"/></svg>`;
}
function renderHeute() {
  const D = state.days, last7 = D.filter(d => d.date >= daysAgo(6));
  $('#metrics').innerHTML = ['steps', 'sleep', 'hrRest', 'kcal'].map(k => {
    const l = D.find(d => d[k] != null), a = avg(last7.map(d => d[k])), c = `var(--${k})`;
    return `<div class="metric"><div class="h" style="color:${c}"><svg viewBox="0 0 24 24">${ICON[k]}</svg>${M[k].n}</div>
      <div class="v">${l ? esc(M[k].f(l[k])) : '–'}${l && M[k].unit ? `<small>${M[k].unit}</small>` : ''}</div>
      <div class="d">${l ? esc(rel(l.date)) + (a != null ? ' · Ø ' + esc(M[k].f(a)) : '') : 'Noch keine Daten'}</div>${spark(k, c)}</div>`;
  }).join('');

  // Erholung: Schlaf letzte Nacht + Ruhepuls im Vergleich zu 14 Tagen
  const r = readiness();
  $('#ready').innerHTML = `<b><span class="dot" style="background:${r.c}"></span>${esc(r.t)}</b><p>${esc(r.d)}</p>`;

  const W = state.workouts.slice(0, 3);
  $('#h-workouts').innerHTML = W.length ? W.map(wRow).join('') : '<div class="empty">Noch keine Workouts. Leg im Tab „Training“ los.</div>';
  $('#synced').textContent = state.synced ? 'Aktualisiert ' + new Date(state.synced).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
}
function readiness() {
  const D = state.days, l = D[0];
  if (!l) return { c: 'var(--label3)', t: 'Noch keine Daten', d: 'Sobald der Kurzbefehl die ersten Werte schickt, siehst du hier, wie erholt du bist.' };
  const base = avg(D.filter(d => d.date < l.date && d.date >= daysAgo(15)).map(d => d.hrRest));
  let score = 0; const why = [];
  if (l.sleep != null) { if (l.sleep >= 7) { score++; why.push(`${hm(l.sleep)} Schlaf`); } else if (l.sleep < 6) { score--; why.push(`nur ${hm(l.sleep)} Schlaf`); } else why.push(`${hm(l.sleep)} Schlaf`); }
  if (l.hrRest != null && base != null) {
    const diff = l.hrRest - base;
    if (diff >= 5) { score--; why.push(`Ruhepuls ${nf(diff)} über deinem Schnitt`); }
    else if (diff <= -2) { score++; why.push('Ruhepuls unter deinem Schnitt'); }
    else why.push('Ruhepuls normal');
  }
  if (score >= 1) return { c: 'var(--kcal)', t: 'Gut erholt', d: why.join(', ') + '. Ein guter Tag für eine harte Einheit.' };
  if (score <= -1) return { c: 'var(--red)', t: 'Eher locker angehen', d: why.join(', ') + '. Heute lieber leichter trainieren oder Pause.' };
  return { c: 'var(--steps)', t: 'Normal', d: (why.join(', ') || 'Wenig Daten') + '. Trainiere wie geplant.' };
}
function wRow(w) {
  const ex = Array.isArray(w.exercises) ? w.exercises.length : 0;
  const sub = [rel(w.date), w.minutes ? w.minutes + ' Min.' : '', ex ? ex + (ex === 1 ? ' Übung' : ' Übungen') : '', w.source === 'health' ? 'Apple Health' : ''].filter(Boolean).join(' · ');
  return `<button class="row" data-w="${w.id}"><span class="ic" style="background:var(--kcal)"><svg viewBox="0 0 24 24">${ICON.dumbbell}</svg></span>
    <span class="main"><b>${esc(w.name)}</b><small>${esc(sub)}</small></span><span class="side">${w.kcal ? esc(nf(w.kcal)) + ' kcal' : ''}</span></button>`;
}

/* ---------- Verlauf ---------- */
$('#mpick').innerHTML = Object.keys(M).map(k => `<button data-m="${k}" style="--c:var(--${k})" aria-pressed="${k === metric}">${M[k].n}</button>`).join('');
$('#mpick').onclick = e => { const b = e.target.closest('button'); if (!b) return; metric = b.dataset.m; for (const x of $('#mpick').children) x.setAttribute('aria-pressed', x === b); renderVerlauf(); };
$('#range').onclick = e => { const b = e.target.closest('button'); if (!b) return; range = +b.dataset.r; for (const x of $('#range').children) x.setAttribute('aria-pressed', x === b); renderVerlauf(); };

function series() {
  const map = new Map(state.days.map(d => [d.date, d[metric]])), pts = [];
  for (let i = range - 1; i >= 0; i--) { const k = daysAgo(i); pts.push({ k, v: map.get(k) ?? null }); }
  return pts;
}
function renderVerlauf() {
  const pts = series(), v = pts.map(p => p.v).filter(x => x != null), a = avg(v);
  $('#c-label').textContent = `${M[metric].n} · Durchschnitt`;
  $('#c-avg').textContent = a == null ? '–' : M[metric].f(a) + (M[metric].unit ? ' ' + M[metric].unit : '');
  $('#c-stats').innerHTML = [['Minimum', v.length ? Math.min(...v) : null], ['Maximum', v.length ? Math.max(...v) : null], ['Tage mit Daten', null]]
    .map(([n, x], i) => `<div><small>${n}</small><b>${i === 2 ? v.length : esc(M[metric].f(x))}</b></div>`).join('');
  const rows = state.days.filter(d => d.date >= daysAgo(range - 1) && d[metric] != null);
  $('#daylist').innerHTML = rows.length ? rows.map(d => `<div class="row"><span class="main"><b>${esc(fmtDay(d.date))}</b></span><span class="side">${esc(M[metric].f(d[metric]))}${M[metric].unit ? ' ' + M[metric].unit : ''}</span></div>`).join('')
    : '<div class="empty">Keine Werte in diesem Zeitraum.</div>';
  drawChart();
}
const chart = $('#chart');
function drawChart() {
  const W = chart.clientWidth, H = chart.clientHeight; if (!W) return;
  const pts = series(), v = pts.map(p => p.v).filter(x => x != null), col = `var(--${metric})`;
  if (!v.length) { chart.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" font-size="15" fill="var(--label2)">Noch keine Werte</text>`; return; }
  const L = 4, R = 40, T = 8, B = 22, iw = W - L - R, ih = H - T - B;
  const isHr = metric === 'hrRest' || metric === 'hrAvg';
  const lo = isHr ? Math.max(0, Math.floor((Math.min(...v) - 8) / 5) * 5) : 0;
  let hi = Math.max(...v) * 1.08; if (hi <= lo) hi = lo + 1;
  const y = x => T + ih - (x - lo) / (hi - lo) * ih, bw = iw / pts.length, a = avg(v);
  let g = '';
  for (let i = 0; i <= 3; i++) {
    const val = lo + (hi - lo) * i / 3;
    g += `<line x1="${L}" x2="${W - R}" y1="${y(val)}" y2="${y(val)}" stroke="var(--sep)" stroke-width="1"/>`;
    if (i) g += `<text x="${W - R + 6}" y="${y(val) + 4}" font-size="11" fill="var(--label2)">${esc(metric === 'sleep' ? nf(val, 1) : nf(val >= 10000 ? val / 1000 : val, 0) + (val >= 10000 ? 'k' : ''))}</text>`;
  }
  const step = range <= 7 ? 1 : range <= 30 ? 7 : 30;
  pts.forEach((p, i) => {
    const x = L + i * bw, w = Math.max(2, bw * (range <= 7 ? .5 : .62));
    if (p.v != null) g += `<rect x="${x + (bw - w) / 2}" y="${y(p.v)}" width="${w}" height="${Math.max(2, T + ih - y(p.v))}" rx="${Math.min(4, w / 2)}" fill="${col}"><title>${esc(fmtDay(p.k) + ': ' + M[metric].f(p.v))}</title></rect>`;
    if ((pts.length - 1 - i) % step === 0) g += `<text x="${x + bw / 2}" y="${H - 5}" text-anchor="middle" font-size="11" fill="var(--label2)">${esc(range <= 7 ? pd(p.k).toLocaleDateString('de-DE', { weekday: 'short' }) : pd(p.k).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' }))}</text>`;
  });
  g += `<line x1="${L}" x2="${W - R}" y1="${y(a)}" y2="${y(a)}" stroke="${col}" stroke-width="1.5" stroke-dasharray="4 4" opacity=".7"/>`;
  chart.innerHTML = g;
}
const ro = new ResizeObserver(drawChart); ro.observe(chart);

/* ---------- Training ---------- */
function renderTraining() {
  const W = state.workouts, wk = W.filter(w => w.date >= daysAgo(6)), m4 = W.filter(w => w.date >= daysAgo(27));
  $('#w-sum').innerHTML = `<div><small>Diese Woche</small><b>${wk.length}</b></div><div><small>Minuten (7 T)</small><b>${esc(nf(wk.reduce((s, w) => s + (w.minutes || 0), 0)))}</b></div><div><small>Ø pro Woche</small><b>${esc(nf(m4.length / 4, 1))}</b></div>`;
  if (!W.length) { $('#w-list').innerHTML = '<h2 class="sh">Workouts</h2><div class="group"><div class="empty">Tippe auf + und trag dein erstes Workout ein.</div></div>'; return; }
  const groups = new Map();
  for (const w of W) {
    const d = pd(w.date), mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const k = ds(mon); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(w);
  }
  $('#w-list').innerHTML = [...groups].map(([k, list]) => {
    const label = k === ds((() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; })()) ? 'Diese Woche' : 'Woche ab ' + pd(k).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
    return `<h2 class="sh">${esc(label)}</h2><div class="group">${list.map(wRow).join('')}</div>`;
  }).join('');
}
document.addEventListener('click', e => { const r = e.target.closest('[data-w]'); if (r) openWorkout(state.workouts.find(w => String(w.id) === r.dataset.w)); });
$('#add-w').onclick = () => openWorkout(null);

function openWorkout(w) {
  draft = w ? { ...w, exercises: (w.exercises || []).map(x => ({ ...x })) } : { date: today(), name: '', minutes: null, kcal: null, exercises: [{ name: '', sets: '', reps: '', weight: '' }] };
  $('#sh-title').textContent = w ? 'Workout bearbeiten' : 'Neues Workout';
  renderSheet(!!w); $('#sheet').hidden = false;
}
function renderSheet(existing) {
  const d = draft;
  const last = n => { // letztes Gewicht dieser Übung als Hilfe
    const hit = state.workouts.flatMap(w => (w.exercises || []).map(x => ({ ...x, date: w.date }))).find(x => x.name && n && x.name.toLowerCase() === n.toLowerCase() && x.weight);
    return hit ? `zuletzt ${hit.weight}` : '';
  };
  $('#sh-body').innerHTML = `
    <div class="quick">${['Push', 'Pull', 'Beine', 'Oberkörper', 'Unterkörper', 'Ganzkörper', 'Cardio'].map(q => `<button type="button" data-q="${q}">${q}</button>`).join('')}</div>
    <div class="group">
      <label class="cell"><span>Art</span><input id="d-name" value="${esc(d.name)}" placeholder="z. B. Push"></label>
      <label class="cell"><span>Datum</span><input id="d-date" type="date" value="${esc(d.date)}"></label>
      <label class="cell"><span>Dauer (Min.)</span><input id="d-min" type="number" inputmode="numeric" value="${esc(d.minutes ?? '')}"></label>
      <label class="cell"><span>Kalorien</span><input id="d-kcal" type="number" inputmode="numeric" value="${esc(d.kcal ?? '')}"></label>
    </div>
    <h2 class="sh">Übungen</h2>
    <div class="exhead"><span>Übung</span><span>Sätze</span><span>Wdh.</span><span>kg</span><span></span></div>
    <div class="group" id="d-ex">${d.exercises.map((x, i) => `<div class="exrow" data-i="${i}">
      <input data-f="name" value="${esc(x.name)}" placeholder="Bankdrücken" title="${esc(last(x.name))}">
      <input data-f="sets" value="${esc(x.sets)}" inputmode="numeric" placeholder="3">
      <input data-f="reps" value="${esc(x.reps)}" inputmode="numeric" placeholder="8">
      <input data-f="weight" value="${esc(x.weight)}" inputmode="decimal" placeholder="60">
      <button type="button" class="rm" aria-label="Übung entfernen">−</button></div>`).join('')}
      <button type="button" class="cell action" id="d-add">Übung hinzufügen</button></div>
    ${existing ? '<div class="group" style="margin-top:28px"><button type="button" class="cell action danger" id="d-del">Workout löschen</button></div>' : ''}`;
}
function syncDraft() {
  if (!draft) return;
  draft.name = $('#d-name').value.trim(); draft.date = $('#d-date').value;
  draft.minutes = $('#d-min').value ? +$('#d-min').value : null; draft.kcal = $('#d-kcal').value ? +$('#d-kcal').value : null;
  for (const row of document.querySelectorAll('.exrow')) for (const inp of row.querySelectorAll('input')) draft.exercises[+row.dataset.i][inp.dataset.f] = inp.value.trim();
}
$('#sh-body').onclick = async e => {
  const q = e.target.closest('[data-q]'); if (q) { $('#d-name').value = q.dataset.q; return; }
  if (e.target.closest('#d-add')) { syncDraft(); draft.exercises.push({ name: '', sets: '', reps: '', weight: '' }); renderSheet(!!draft.id); return; }
  const rm = e.target.closest('.rm'); if (rm) { syncDraft(); draft.exercises.splice(+rm.parentElement.dataset.i, 1); renderSheet(!!draft.id); return; }
  const del = e.target.closest('#d-del');
  if (del) {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Wirklich löschen?'; return; }
    const { error } = await sb.from('workouts').delete().eq('id', draft.id);
    if (error) { toast('Löschen fehlgeschlagen'); return; }
    closeSheet(); toast('Gelöscht'); load();
  }
};
function closeSheet() { $('#sheet').hidden = true; draft = null; }
$('#sh-cancel').onclick = closeSheet;
$('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });
$('#sh-save').onclick = async () => {
  syncDraft();
  if (!draft.name) { toast('Bitte eine Art eintragen'); $('#d-name').focus(); return; }
  if (!draft.date) { toast('Bitte ein Datum wählen'); return; }
  const row = { date: draft.date, name: draft.name, minutes: draft.minutes, kcal: draft.kcal, exercises: draft.exercises.filter(x => x.name) };
  const { error } = draft.id ? await sb.from('workouts').update(row).eq('id', draft.id) : await sb.from('workouts').insert(row);
  if (error) { toast('Speichern fehlgeschlagen'); return; }
  closeSheet(); toast('Gespeichert'); load();
};

/* ---------- Trainingsplan (regelbasiert, ohne KI) ---------- */
const POOL = {
  squat: ['Kniebeuge', 'Beinpresse', 'Bulgarian Split Squat', 'Goblet Squat'],
  hinge: ['Rumänisches Kreuzheben', 'Hip Thrust', 'Kreuzheben', 'Beinbeuger an der Maschine'],
  hpush: ['Bankdrücken', 'Schrägbankdrücken (Kurzhantel)', 'Kurzhantel-Bankdrücken', 'Dips'],
  vpush: ['Schulterdrücken (Kurzhantel)', 'Military Press', 'Arnold Press'],
  hpull: ['Rudern am Kabel', 'Kurzhantelrudern einarmig', 'T-Bar-Rudern', 'Brustgestütztes Rudern'],
  vpull: ['Latzug', 'Klimmzüge (ggf. unterstützt)', 'Latzug eng'],
  side: ['Seitheben', 'Face Pulls', 'Reverse Flys'],
  bi: ['Bizepscurls (Kurzhantel)', 'Hammercurls', 'SZ-Curls'],
  tri: ['Trizepsdrücken am Kabel', 'Überkopf-Trizepsstrecken', 'French Press'],
  legacc: ['Beinstrecker', 'Ausfallschritte', 'Wadenheben'],
  core: ['Plank', 'Hanging Leg Raises', 'Cable Crunch'],
};
const DAYS = {
  'Ganzkörper': ['squat', 'hpush', 'hpull', 'hinge', 'vpush', 'vpull', 'core', 'bi'],
  'Oberkörper': ['hpush', 'hpull', 'vpush', 'vpull', 'side', 'bi', 'tri', 'core'],
  'Unterkörper': ['squat', 'hinge', 'legacc', 'legacc', 'core', 'legacc'],
  'Push': ['hpush', 'vpush', 'hpush', 'side', 'tri', 'tri'],
  'Pull': ['vpull', 'hpull', 'hpull', 'side', 'bi', 'bi'],
  'Beine': ['squat', 'hinge', 'legacc', 'legacc', 'core', 'legacc'],
};
const SPLIT = { 2: ['Ganzkörper', 'Ganzkörper'], 3: ['Ganzkörper', 'Ganzkörper', 'Ganzkörper'], 4: ['Oberkörper', 'Unterkörper', 'Oberkörper', 'Unterkörper'], 5: ['Push', 'Pull', 'Beine', 'Oberkörper', 'Unterkörper'], 6: ['Push', 'Pull', 'Beine', 'Push', 'Pull', 'Beine'] };
const GOAL = {
  'Muskelaufbau': { main: ['3–4', '6–10', '2 min'], acc: ['3', '10–12', '60–90 s'] },
  'Kraft': { main: ['4–5', '3–5', '3 min'], acc: ['3', '8–10', '90 s'] },
  'Fett verlieren': { main: ['3', '8–12', '90 s'], acc: ['2–3', '12–15', '45–60 s'], finisher: '10–15 Min. Intervalle auf Rad oder Rudergerät' },
  'Allgemeine Fitness': { main: ['3', '8–12', '90 s'], acc: ['2–3', '10–15', '60 s'], finisher: '10 Min. lockeres Cardio' },
};
const MAIN = new Set(['squat', 'hinge', 'hpush', 'vpush', 'hpull', 'vpull']);

function buildPlan(goal, days, minutes, level) {
  const g = GOAL[goal], split = SPLIT[days];
  let n = Math.max(4, Math.min(8, Math.round(minutes / 10)));
  if (level === 'Anfänger') n = Math.min(n, 5); if (level === 'Erfahren') n = Math.min(8, n + 1);
  const count = {};
  const tage = split.map((type, di) => {
    count[type] = (count[type] || 0) + 1; const v = count[type] - 1; // Variante A/B/C
    const used = new Set();
    const ue = DAYS[type].slice(0, n).map((pat, i) => {
      const pool = POOL[pat]; let name = pool[(v + i) % pool.length], k = 0;
      while (used.has(name) && k < pool.length) name = pool[(v + i + ++k) % pool.length];
      used.add(name);
      const [s, r, p] = MAIN.has(pat) && i < 3 ? g.main : g.acc;
      const sets = level === 'Anfänger' ? s.replace(/\d+–(\d+)/, '$1').replace(/^4$/, '3') : s;
      return { name, saetze: pat === 'core' ? '3' : sets, wdh: pat === 'core' ? (name === 'Plank' ? '30–45 s' : '10–15') : r, pause: p };
    });
    if (g.finisher) ue.push({ name: 'Finisher', saetze: '', wdh: g.finisher, pause: '' });
    return { tag: `Tag ${di + 1} · ${type}${count[type] > 1 || split.filter(x => x === type).length > 1 ? ' ' + 'ABC'[v] : ''}`, uebungen: ue };
  });
  const notes = [
    'Steigere Gewicht oder Wiederholungen, sobald du das obere Ende der Spanne in allen Sätzen schaffst.',
    level === 'Anfänger' ? 'Technik vor Gewicht: die ersten 2–3 Wochen bewusst leichter starten.' : 'Die letzten Sätze sollten 1–2 Wiederholungen vor dem Muskelversagen enden.',
    days >= 4 ? 'Zwischen gleichen Muskelgruppen mindestens 48 Stunden Pause lassen.' : 'Zwischen den Einheiten jeweils einen Ruhetag einplanen.',
  ];
  const s7 = avg(state.days.filter(d => d.date >= daysAgo(6)).map(d => d.sleep));
  if (s7 != null && s7 < 6.5) notes.push(`Dein Schlaf lag zuletzt bei Ø ${hm(s7)}: Diese Woche pro Übung lieber einen Satz weniger.`);
  const r3 = avg(state.days.filter(d => d.date >= daysAgo(2)).map(d => d.hrRest)), r14 = avg(state.days.filter(d => d.date >= daysAgo(16) && d.date < daysAgo(2)).map(d => d.hrRest));
  if (r3 != null && r14 != null && r3 - r14 >= 4) notes.push('Dein Ruhepuls ist gerade erhöht: Die ersten Einheiten etwas lockerer angehen.');
  return { titel: `${goal} · ${days}× pro Woche`, ziel: goal, hinweise: notes, tage };
}
function planHTML(p) {
  return `<h3>${esc(p.titel)}</h3><ul class="notes">${(p.hinweise || []).map(h => `<li>${esc(h)}</li>`).join('')}</ul>` +
    p.tage.map(t => `<div class="pday"><h4>${esc(t.tag.toUpperCase())}</h4><div class="group">${t.uebungen.map(u =>
      `<div class="ex"><b>${esc(u.name)}</b><span>${u.saetze ? esc(u.saetze) + ' × ' : ''}${esc(u.wdh)}</span>${u.pause ? `<small>Pause ${esc(u.pause)}</small>` : ''}</div>`).join('')}</div></div>`).join('');
}
$('#f-plan').onsubmit = e => {
  e.preventDefault();
  shownPlan = buildPlan($('#p-goal').value, +$('#p-days').value, +$('#p-min').value, $('#p-lvl').value);
  $('#p-out').innerHTML = `<div class="plan">${planHTML(shownPlan)}<button class="btn" id="p-save">Plan speichern</button></div>`;
  $('#p-out').scrollIntoView({ behavior: 'smooth', block: 'start' });
};
$('#p-out').onclick = async e => {
  if (e.target.id === 'p-save') {
    const { error } = await sb.from('plans').insert({ plan: shownPlan });
    if (error) { toast('Speichern fehlgeschlagen'); return; }
    toast('Plan gespeichert'); $('#p-out').innerHTML = ''; load();
  }
  if (e.target.id === 'p-del') {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Wirklich löschen?'; return; }
    const { error } = await sb.from('plans').delete().eq('id', e.target.dataset.id);
    if (error) { toast('Löschen fehlgeschlagen'); return; }
    toast('Gelöscht'); $('#p-out').innerHTML = ''; load();
  }
};
function renderPlans() {
  const P = state.plans; $('#p-saved-h').hidden = !P.length;
  $('#p-saved').innerHTML = P.map(p => `<button class="row" data-p="${p.id}"><span class="ic" style="background:var(--tint)"><svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="16" rx="3"/><path d="M4 10h16"/></svg></span>
    <span class="main"><b>${esc(p.plan.titel)}</b><small>${esc(new Date(p.created_at).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }))}</small></span><span class="side">›</span></button>`).join('');
}
$('#p-saved').onclick = e => {
  const r = e.target.closest('[data-p]'); if (!r) return;
  const p = state.plans.find(x => String(x.id) === r.dataset.p); if (!p) return;
  $('#p-out').innerHTML = `<div class="plan">${planHTML(p.plan)}<div class="group" style="margin-top:20px"><button class="cell action danger" id="p-del" data-id="${p.id}">Plan löschen</button></div></div>`;
  $('#p-out').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

/* ---------- Einstellungen ---------- */
$('#logout').onclick = async () => { await sb.auth.signOut(); localStorage.removeItem(CACHE); user = null; show('login'); };
$('#disconnect').onclick = async e => {
  const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Wirklich trennen?'; return; }
  await sb.auth.signOut(); localStorage.removeItem(CFG); localStorage.removeItem(CACHE); location.reload();
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-copy]'); if (!b) return;
  try { await navigator.clipboard.writeText($('#' + b.dataset.copy).textContent); toast('Kopiert'); } catch { toast('Kopieren nicht möglich'); }
});

/* ---------- Offline-Fähigkeit ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

boot();
