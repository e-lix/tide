import * as L from './logic.js';

const KEY = 'tide.v1';
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const now = () => L.isoOf(new Date());

// ---------- storage: this phone only ----------
let state = load();
function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return L.freshState();
  try { return L.normalize(JSON.parse(raw)); } catch {
    localStorage.setItem(`${KEY}.unreadable`, raw); // keep it, never overwrite it silently
    return L.freshState();
  }
}
function change(fn, message, undoable) {
  const before = JSON.stringify(state);
  fn(state);
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {
    state = JSON.parse(before);
    toast('Not saved. This phone is out of storage for Tide.');
    render();
    return false;
  }
  if (message) toast(message, undoable && (() => { change((s) => Object.assign(s, JSON.parse(before))); }));
  render();
  return true;
}

let toastTimer, undo;
function toast(text, onUndo) {
  undo = onUndo;
  $('#toast').innerHTML = `<span>${esc(text)}</span>${onUndo ? '<button data-act="undo">Undo</button>' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').innerHTML = ''; }, onUndo ? 8000 : 4000);
}

// ---------- formatting ----------
const asDate = (iso) => new Date(`${iso}T12:00:00`);
const fmt = (iso, o) => new Intl.DateTimeFormat('en-GB', o).format(asDate(iso));
const short = (iso) => fmt(iso, { day: 'numeric', month: 'short' });
function dayName(iso) {
  const n = L.daysBetween(iso, now());
  return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : fmt(iso, { weekday: 'short', day: 'numeric', month: 'short' });
}
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- gauge ----------
const gaugeStyle = (m) => `--level:${50 + m * 8.4}%;--water:var(--water-${L.moodBand(m)})`;
const waterHtml = '<span class="water"><svg viewBox="0 0 800 14" preserveAspectRatio="none" aria-hidden="true"><path d="M0 14V7Q50 -5 100 7T200 7T300 7T400 7T500 7T600 7T700 7T800 7V14Z"/></svg></span><span class="midline"></span>';
const ticks = '<span class="ticks" aria-hidden="true"><span>+5</span><span>0</span><span>−5</span></span>';

// ---------- screens ----------
const view = { tab: 'today', range: 30, pick: null };
const ICONS = {
  today: '<path d="M3 15c3-4 6-4 9 0s6 4 9 0M3 20c3-4 6-4 9 0s6 4 9 0"/><circle cx="12" cy="6" r="3"/>',
  mood: '<path d="M4 12h16M7 12V6M12 12v7M17 12V9"/>',
  more: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',
};
const TABS = [['today', 'Today'], ['mood', 'Mood'], ['more', 'Me']];

function render() {
  const y = scrollY;
  $('#view').innerHTML = { today, mood: moodView, more }[view.tab]();
  $('#tabs').innerHTML = TABS.map(([id, name]) => `<button data-act="tab" data-id="${id}" ${view.tab === id ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg>${name}</button>`).join('');
  if (view.tab === 'mood') drawChart();
  scrollTo(0, y);
}

const seg = (act, on, opts, label) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([v, n]) => `<button data-act="${act}" data-id="${v}" aria-pressed="${String(on) === String(v)}">${n}</button>`).join('')}</div>`;

const onIphone = /iPhone|iPod/.test(navigator.userAgent);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

function today() {
  const t = now();
  const d = state.days[t];
  const cards = [];
  if (onIphone && !installed) {
    cards.push('<div class="note"><h2>Put Tide on your Home Screen first</h2><p>Tap Share, then Add to Home Screen, and open it from there. iPhone keeps the Home Screen app\'s data separate from Safari, so what you log here won\'t follow you.</p></div>');
  }
  if (!state.settings.ready) {
    cards.push('<div class="note"><h2>Set your sleep</h2><p>Tell Tide how much sleep you need and what to ask you about.</p><div><button class="btn main slim" data-act="settings">Set up</button></div></div>');
  }
  for (const s of L.signals(state, t)) {
    cards.push(`<div class="note"><h2>${esc(s.title)}</h2><p>${esc(s.body)}</p><div><button class="btn slim" data-act="care" data-id="${s.id}">See my plan</button></div></div>`);
  }
  if (moneyCount() && !state.settings.moneySaved) {
    cards.push(`<div class="note"><h2>Money has its own app now</h2><p>Save your money file here, then open it in Douro. ${plural(moneyCount(), 'record')} will move over, and nothing is deleted from Tide.</p><div><button class="btn main slim" data-act="money-file">Save my money file</button></div></div>`);
  }
  const backupAge = state.settings.lastBackup ? L.daysBetween(state.settings.lastBackup, t) : null;
  const logged = Object.keys(state.days).length;
  if (logged >= 15 && (backupAge === null || backupAge >= 30)) {
    cards.push('<div class="note"><h2>Save a backup</h2><p>Everything lives on this phone only. A backup file covers you if it gets lost.</p><div><button class="btn slim" data-act="backup">Save backup</button></div></div>');
  }

  return `<header class="head"><h1>${fmt(t, { weekday: 'long', day: 'numeric', month: 'long' })}</h1></header>
  <button class="gauge" data-act="checkin" style="${gaugeStyle(d ? d.mood : 0)}" aria-label="${d ? `Mood today: ${L.MOOD_WORDS[d.mood]}. Edit check-in` : 'Check in for today'}">
    ${waterHtml}${ticks}
    <span class="says"><span class="plate"><span class="word">${d ? L.MOOD_WORDS[d.mood] : 'How are you?'}</span>${d ? `<br><span class="soft small">${esc(dayFacts(d) || 'Mood saved')}</span>` : ''}</span></span>
    <span class="foot"><span class="pill">${d ? 'Edit check-in' : 'Check in'}</span></span>
  </button>
  ${cards.join('')}`;
}

function dayFacts(d) {
  return [d.sleep != null && `${d.sleep} h sleep`, d.energy && `energy ${d.energy}/5`,
    d.meds && { yes: 'meds taken', some: 'some meds', no: 'meds not taken' }[d.meds]].filter(Boolean).join(', ');
}

// Money moved to Douro. What was logged here stays saved, and in every backup, until you erase Tide.
const moneyCount = () => state.tx.length + state.bills.length + state.wait.length;

function moodView() {
  const t = now();
  const dates = Object.keys(state.days).filter((d) => d > L.addDays(t, -view.range) && d <= t).sort().reverse();
  return `<header class="head"><h1>Mood</h1><button class="btn main slim" data-act="checkin">Check in</button></header>
  ${seg('range', view.range, [[14, '2 weeks'], [30, '30 days'], [90, '90 days']], 'Time range')}
  <section class="card"><div class="readout row" id="readout"></div><svg class="chart" id="chart" tabindex="0" role="img" aria-label="Mood, sleep and focus for the last ${view.range} days. Use left and right arrows to read each day. The list below has the same values."></svg></section>
  ${dates.length ? `<button class="btn" data-act="summary">Summary for my doctor</button>
  <section class="stack"><h2>Check-ins</h2><ul class="list">${dates.map((d) => { const x = state.days[d]; return `<li><button class="item" data-act="checkin" data-id="${d}"><span>${dayName(d)}<small>${esc([dayFacts(x), ...x.tags].filter(Boolean).join(', '))}</small></span><span><i class="dot ${L.moodBand(x.mood)}"></i>${L.MOOD_WORDS[x.mood]}</span></button></li>`; }).join('')}</ul></section>`
    : '<p class="soft">Your days show up here once you check in. Missed days are fine: they stay blank, and you can fill them in later.</p>'}`;
}

function more() {
  const p = state.plan;
  const has = p.up || p.down || p.helps || p.name;
  return `<header class="head"><h1>Me</h1></header>
  <section class="card stack"><h2>My plan</h2>${has ? planHtml('all') : '<p>Write down your early signs and what helps while things are steady. Tide shows it back to you on the hard days.</p>'}
    <button class="btn ${has ? '' : 'main'}" data-act="plan">${has ? 'Edit plan' : 'Write my plan'}</button></section>
  <button class="btn" data-act="care" data-id="now">I need help now</button>
  <ul class="list">
    <li><button class="item" data-act="settings"><span>Settings<small>Sleep, medication, behaviours</small></span><span aria-hidden="true">›</span></button></li>
    <li><button class="item" data-act="backup"><span>Save a backup<small>${state.settings.lastBackup ? `Last saved ${dayName(state.settings.lastBackup)}` : 'Not saved yet'}</small></span><span aria-hidden="true">›</span></button></li>
    <li><label class="item" style="position:relative"><span>Restore a backup<small>Replaces what is in Tide now</small></span><span aria-hidden="true">›</span><input type="file" id="restore" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;width:100%"></label></li>
    ${moneyCount() ? `<li><button class="item" data-act="money-file"><span>Save my money file<small>${plural(moneyCount(), 'record')} to open in Douro</small></span><span aria-hidden="true">›</span></button></li>` : ''}
    <li><button class="item" data-act="erase"><span style="color:var(--danger)">Erase everything</span><span></span></button></li>
  </ul>
  <p class="soft small">Your entries stay on this phone. Tide has no account, no tracking and no server copy. Backup files aren't encrypted, so keep them somewhere private.</p>`;
}

function planHtml(which) {
  const p = state.plan;
  const tel = p.phone.replace(/[^\d+]/g, '');
  const part = (title, text) => (text ? `<div><h3>${title}</h3><p class="pre">${esc(text)}</p></div>` : '');
  return `${which !== 'down' ? part('Signs I\'m going up', p.up) : ''}${which !== 'up' ? part('Signs I\'m going down', p.down) : ''}${part('What helps', p.helps)}
  ${tel ? `<a class="btn main" href="tel:${esc(tel)}">Call ${esc(p.name || p.phone)}</a>` : p.name ? part('Who I talk to', p.name) : ''}`;
}

// ---------- chart: three strips sharing one row of days ----------
let chart;
function drawChart() {
  const svg = $('#chart');
  const t = now(), W = svg.clientWidth || 320, n = view.range;
  const days = L.lastDays(t, n);
  const gutter = 34, slot = (W - gutter) / n, bw = Math.min(14, Math.max(2, slot - 2));
  const x = (i) => gutter + slot * i + slot / 2;
  const bar = (i, from, to, fill) => {
    const h = Math.abs(to - from), r = Math.min(4, bw / 2, h), l = x(i) - bw / 2, dir = to < from ? 1 : -1;
    return `<path fill="var(--${fill})" d="M${l} ${from}V${to + r * dir}Q${l} ${to} ${l + r} ${to}H${l + bw - r}Q${l + bw} ${to} ${l + bw} ${to + r * dir}V${from}Z"/>`;
  };
  const rule = (y) => `<line x1="${gutter}" x2="${W}" y1="${y}" y2="${y}" stroke="var(--line)"/>`;
  const tick = (y, s) => `<text x="0" y="${y + 4}">${s}</text>`;
  const mid = 82, unit = 11;
  let s = `<text class="t" x="0" y="13">Mood</text>${rule(mid)}${tick(mid - 5 * unit + 3, '+5')}${tick(mid, '0')}${tick(mid + 5 * unit - 3, '−5')}`;
  const sBase = 238, sMax = Math.max(12, ...days.map((d) => state.days[d]?.sleep || 0)), sy = (h) => sBase - (h / sMax) * 58;
  s += `<text class="t" x="0" y="167">Sleep, hours</text>${rule(sBase)}${tick(sBase - 4, '0')}`;
  const fBase = 330, fy = (v) => fBase - v * 10;
  s += `<text class="t" x="0" y="268">Focus, 1 to 5</text>${rule(fBase)}${tick(fy(5) + 3, '5')}${tick(fBase - 4, '0')}`;
  days.forEach((d, i) => {
    const e = state.days[d];
    if (e) {
      s += e.mood ? bar(i, mid, mid - e.mood * unit, e.mood > 0 ? 'high' : 'low') : `<circle cx="${x(i)}" cy="${mid}" r="${Math.min(4, Math.max(2, bw / 2))}" fill="var(--steady)"/>`;
      if (e.sleep) s += bar(i, sBase, sy(e.sleep), 'steady');
      if (e.focus) s += bar(i, fBase, fy(e.focus), 'accent');
    }
  });
  const goal = state.settings.sleepTarget;
  s += `<line x1="${gutter}" x2="${W}" y1="${sy(goal)}" y2="${sy(goal)}" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${W}" y="167" text-anchor="end">dashed line: ${goal} h need</text>`;
  s += `<text x="${gutter}" y="350">${short(days[0])}</text><text x="${W}" y="350" text-anchor="end">Today</text><path id="cross" fill="none" stroke="var(--ink)" opacity=".55"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} 356`); svg.setAttribute('height', 356);
  svg.innerHTML = s;
  chart = { days, x, gutter, slot };
  const at = days.indexOf(view.pick);
  pick(at < 0 ? n - 1 : at);
}
function pick(i) {
  i = Math.max(0, Math.min(chart.days.length - 1, i));
  const d = chart.days[i], e = state.days[d];
  view.pick = d; chart.i = i;
  const cx = chart.x(i);
  $('#cross').setAttribute('d', `M${cx} 22V146M${cx} 176V238M${cx} 276V330`); // gaps leave the strip titles readable
  $('#readout').innerHTML = `<div aria-live="polite"><strong>${dayName(d)}: ${e ? `${L.MOOD_WORDS[e.mood]} (${signed(e.mood)})` : 'no check-in'}</strong><p class="soft small">${esc([e?.sleep != null && `${e.sleep} h sleep`, e?.focus && `focus ${e.focus}/5`].filter(Boolean).join(', '))}</p></div><button class="btn slim" data-act="checkin" data-id="${d}">${e ? 'Edit' : 'Fill in'}</button>`;
}

// ---------- sheets ----------
const dlg = $('#sheet');
function sheet(title, body, { form, save, extra = '' } = {}) {
  const tag = form ? 'form' : 'div';
  dlg.innerHTML = `<${tag} class="sheet" ${form ? `data-form="${form}" novalidate` : ''}><div class="head"><h2 id="sheet-title">${esc(title)}</h2><button type="button" class="link" data-act="close">Close</button></div>${body}<div class="foot-bar">${form ? `<p class="error" role="alert"></p><button class="btn main" id="save">${save || 'Save'}</button>` : ''}${extra}</div></${tag}>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
const close = () => { if (dlg.open) dlg.close(); };
const fail = (text) => { $('.error', dlg).textContent = text; };
const chips = (name, opts, on, { multi, even } = {}) => `<div class="chips ${even ? 'even' : ''}">${opts.map(([v, n]) => `<label><input type="${multi ? 'checkbox' : 'radio'}" name="${name}" value="${esc(v)}" ${(multi ? on.includes(v) : String(on) === String(v)) ? 'checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>`;
const group = (label, inner) => `<fieldset><legend>${label}</legend>${inner}</fieldset>`;
const field = (label, inner, hint) => `<label class="field"><span>${label}</span>${inner}${hint ? `<small>${hint}</small>` : ''}</label>`;
const toggle = (name, label, on) => `<label class="switch"><span>${label}</span><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><i></i></label>`;
let draft; // the check-in being edited
function checkin(date = now(), keep) {
  const saved = state.days[date];
  const d = saved || keep || { mood: 0, sleep: null, energy: null, focus: null, irrit: null, anx: null, meds: null, tags: [], note: '' };
  draft = { mood: d.mood, sleep: d.sleep, date, dirty: !saved && !!keep };
  const known = [...new Set([...state.settings.behaviours, ...d.tags])];
  sheet('Check in', `
    ${field('Day', `<input type="date" name="date" value="${date}" max="${now()}">`)}
    <div class="gauge-row"><div class="gauge" id="slider" role="slider" tabindex="0" aria-label="Mood" aria-orientation="vertical" aria-valuemin="-5" aria-valuemax="5">${waterHtml}${ticks}<span class="says"><span class="plate"><span class="word" id="mood-word"></span></span></span></div>
      <div class="steps"><button type="button" class="btn" data-act="mood" data-id="1" aria-label="Mood up">+</button><button type="button" class="btn" data-act="mood" data-id="-1" aria-label="Mood down">−</button></div></div>
    <p class="soft small">Mood is enough. Everything below is optional.</p>
    ${group('Sleep last night', `<div class="stepper"><button type="button" class="btn" data-act="sleep" data-id="-0.5" aria-label="Less sleep">−</button><output id="sleep-out"></output><button type="button" class="btn" data-act="sleep" data-id="0.5" aria-label="More sleep">+</button></div>`)}
    ${state.settings.meds ? group('Medication', chips('meds', [['yes', 'Taken'], ['some', 'Some'], ['no', 'Not taken']], d.meds, { even: true })) : ''}
    ${group('Energy', chips('energy', [[1, 'Empty'], [2, 'Low'], [3, 'Normal'], [4, 'High'], [5, 'Racing']], d.energy, { even: true }))}
    ${group('Focus', chips('focus', [[1, 'None'], [2, 'Patchy'], [3, 'Okay'], [4, 'Good'], [5, 'Locked in']], d.focus, { even: true }))}
    ${group('Irritability', chips('irrit', [[0, 'None'], [1, 'Mild'], [2, 'Strong'], [3, 'Severe']], d.irrit, { even: true }))}
    ${group('Anxiety', chips('anx', [[0, 'None'], [1, 'Mild'], [2, 'Strong'], [3, 'Severe']], d.anx, { even: true }))}
    ${known.length ? group('Today I noticed', chips('tags', known.map((k) => [k, k]), d.tags, { multi: true })) : ''}
    ${field('Note', `<textarea name="note" maxlength="2000">${esc(d.note)}</textarea>`)}`,
  { form: 'checkin', extra: saved ? '<button type="button" class="btn danger" data-act="day-del">Delete this check-in</button>' : '' });
  showDraft();
}
function showDraft() {
  const g = $('#slider'), w = L.MOOD_WORDS[draft.mood];
  g.style = gaugeStyle(draft.mood);
  g.setAttribute('aria-valuenow', draft.mood); g.setAttribute('aria-valuetext', `${w}, ${signed(draft.mood)}`);
  $('#mood-word').textContent = w;
  $('#save').textContent = `Save as “${w}”`;
  $('#sleep-out').textContent = draft.sleep == null ? 'Not set' : `${draft.sleep} h`;
}
function setMood(m) { draft.mood = Math.max(-5, Math.min(5, m)); draft.dirty = true; showDraft(); }
function readCheckin() {
  const f = new FormData($('form', dlg));
  const n = (k) => (f.get(k) === null ? null : Number(f.get(k)));
  return { mood: draft.mood, sleep: draft.sleep, energy: n('energy'), focus: n('focus'), irrit: n('irrit'), anx: n('anx'), meds: f.get('meds'), tags: f.getAll('tags'), note: f.get('note').trim() };
}

function settingsSheet() {
  const s = state.settings;
  sheet('Settings', `${field('Hours of sleep you need', `<input name="sleepTarget" inputmode="decimal" autocomplete="off" value="${s.sleepTarget}">`, 'Tide compares your nights to this.')}
    ${toggle('meds', 'Ask about medication', s.meds)}
    ${field('Behaviours to tick off, one per line', `<textarea name="behaviours" rows="9">${esc(s.behaviours.join('\n'))}</textarea>`)}`, { form: 'settings' });
}
function planSheet() {
  const p = state.plan;
  const area = (k, label) => field(label, `<textarea name="${k}" maxlength="2000">${esc(p[k])}</textarea>`);
  sheet('My plan', `${area('up', 'Signs I\'m going up')}${area('down', 'Signs I\'m going down')}${area('helps', 'What helps')}
    ${field('Someone I trust', `<input name="name" maxlength="100" autocomplete="off" value="${esc(p.name)}">`)}
    ${field('Their phone number', `<input name="phone" type="tel" maxlength="40" autocomplete="off" value="${esc(p.phone)}">`)}`, { form: 'plan' });
}
function careSheet(kind) {
  const [title, text, which] = {
    low: ['Today is very low', 'You don\'t have to get through it by yourself. Reaching one person is enough for now.', 'down'],
    high: ['Today is very high', 'It can feel great and still cost you later. Big purchases and big decisions can wait. Sleep comes first.', 'up'],
    up: ['When I\'m going up', 'Protect tonight\'s sleep, and let big decisions wait.', 'up'],
    down: ['When I\'m going down', 'Small and close: food, daylight, one person.', 'down'],
    meds: ['Back on track with meds', 'Call your pharmacist or prescriber and ask how to restart.', 'all'],
    now: ['Help now', 'You don\'t have to handle this by yourself.', 'all'],
  }[kind];
  const p = state.plan;
  const empty = !(p.up || p.down || p.helps || p.name || p.phone);
  sheet(title, `<p>${text}</p><div class="stack">${planHtml(which)}</div>
    ${empty ? '<button class="btn" data-act="plan">Write my plan</button>' : ''}
    <div class="note"><p>If you might hurt yourself, or you don't feel safe, call your local emergency number now. In the EU that's <a href="tel:112">112</a>.</p><p><a href="https://findahelpline.com" target="_blank" rel="noopener noreferrer">Find a helpline in your country</a></p></div>`);
}
function summarySheet(notes) {
  const text = L.clinicSummary(state, now(), view.range, notes);
  sheet('Summary for my doctor', `${toggle('notes', 'Include my notes', notes)}<pre id="summary">${esc(text)}</pre>`,
    { extra: `<button class="btn main" data-act="share">${navigator.share ? 'Share' : 'Copy'}</button>` });
}

async function shareSummary() {
  const text = $('#summary').textContent;
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); close(); toast('Summary copied'); }
  } catch (e) { if (e.name !== 'AbortError') { close(); toast('Sharing didn\'t work. Try again.'); } }
}
async function sendFile(data, name) {
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  if (onIphone && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
}
async function backup() {
  const t = now();
  try {
    await sendFile({ ...state, settings: { ...state.settings, lastBackup: t } }, `tide-backup-${t}.json`);
    change((s) => { s.settings.lastBackup = t; }, 'Backup file made');
  } catch (e) { if (e.name !== 'AbortError') toast('The backup didn\'t save. Try again.'); }
}
async function moneyFile() {
  const t = now();
  try {
    await sendFile(L.moneyOnly(state), `tide-money-${t}.json`);
    change((s) => { s.settings.moneySaved = t; }, 'Money file made. Open it in Douro.');
  } catch (e) { if (e.name !== 'AbortError') toast('The file didn\'t save. Try again.'); }
}
async function restore(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const next = L.normalize(JSON.parse(await file.text()));
    change((s) => Object.assign(s, next), `Restored ${plural(Object.keys(next.days).length, 'check-in')}`, true);
  } catch { toast('That file isn\'t a Tide backup.'); }
}

// ---------- actions ----------
const actions = {
  tab(id) { view.tab = id; render(); scrollTo(0, 0); $('#view').focus({ preventScroll: true }); },
  range(id) { view.range = Number(id); view.pick = null; render(); },
  close, undo() { const u = undo; undo = null; $('#toast').innerHTML = ''; u?.(); },
  checkin: (id) => checkin(id || now()),
  mood: (id) => setMood(draft.mood + Number(id)),
  sleep(id) { draft.sleep = draft.sleep == null ? state.settings.sleepTarget : Math.max(0, Math.min(24, draft.sleep + Number(id))); draft.dirty = true; showDraft(); },
  'day-del'() { const d = draft.date; close(); change((s) => { delete s.days[d]; }, 'Check-in deleted', true); },
  settings: settingsSheet, plan: planSheet, care: careSheet, backup, 'money-file': moneyFile, share: shareSummary, summary: () => summarySheet(false),
  erase() { sheet('Erase everything?', `<p>This deletes every check-in and your plan from this phone. It can't be undone unless you have a backup.</p>${moneyCount() ? `<p>Tide also still holds ${plural(moneyCount(), 'money record')}. Save your money file first if they aren't in Douro yet.</p>` : ''}`, { extra: '<button class="btn" data-act="backup">Save a backup first</button><button class="btn danger" data-act="erase-yes">Erase everything</button>' }); },
  'erase-yes'() { localStorage.removeItem(KEY); localStorage.removeItem(`${KEY}.unreadable`); state = L.freshState(); undo = null; close(); toast('Everything is erased'); render(); },
};

const forms = {
  checkin(f) {
    if (!L.isDate(f.get('date')) || f.get('date') > now()) return fail('Pick a day up to today.');
    const d = readCheckin(), date = f.get('date');
    if (!change((s) => { s.days[date] = d; }, 'Checked in', true)) return close();
    close();
    if (date === now() && d.mood <= -4) careSheet('low');
    else if (date === now() && d.mood >= 4) careSheet('high');
  },
  settings(f) {
    const sleepTarget = Number(f.get('sleepTarget').replace(',', '.'));
    if (!(sleepTarget >= 4 && sleepTarget <= 12)) return fail('Sleep goes from 4 to 12 hours.');
    const behaviours = [...new Set(f.get('behaviours').split('\n').map((b) => b.trim().slice(0, 40)).filter(Boolean))].slice(0, 40);
    change((s) => { Object.assign(s.settings, { ready: true, sleepTarget, meds: !!f.get('meds'), behaviours }); }, 'Settings saved');
    navigator.storage?.persist?.();
    close();
  },
  plan(f) { change((s) => { for (const k of Object.keys(s.plan)) s.plan[k] = f.get(k).trim(); }, 'Plan saved'); close(); },
};

// ---------- events ----------
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) { e.preventDefault(); actions[b.dataset.act](b.dataset.id); }
  else if (e.target === dlg && !$('form', dlg)) close(); // tapping outside never throws away a half-filled form
});
document.addEventListener('submit', (e) => { e.preventDefault(); forms[e.target.dataset.form](new FormData(e.target)); });
document.addEventListener('change', (e) => {
  if (e.target.id === 'restore') restore(e.target);
  if (e.target.name === 'notes') summarySheet(e.target.checked);
  if (!e.target.closest('[data-form=checkin]')) return;
  if (e.target.name === 'date') { if (L.isDate(e.target.value) && e.target.value <= now()) checkin(e.target.value, draft.dirty && !state.days[draft.date] ? readCheckin() : null); } else draft.dirty = true;
});
// Tapping a chosen answer again clears it, so an optional question can go back to blank.
let wasChecked = null;
dlg.addEventListener('pointerdown', (e) => {
  const r = e.target.closest('.chips label')?.querySelector('input[type=radio]');
  wasChecked = r?.checked && e.target.closest('[data-form=checkin]') ? r : null;
  const g = e.target.closest('#slider');
  if (g) { g.setPointerCapture(e.pointerId); slide(e, g); }
});
dlg.addEventListener('click', (e) => { if (wasChecked && e.target === wasChecked) { wasChecked.checked = false; wasChecked = null; draft.dirty = true; } });
dlg.addEventListener('pointermove', (e) => { const g = e.target.closest('#slider'); if (g?.hasPointerCapture(e.pointerId)) slide(e, g); });
function slide(e, g) {
  const r = g.getBoundingClientRect();
  const m = Math.round((50 - ((e.clientY - r.top) / r.height) * 100) / 8.4);
  if (m !== draft.mood) setMood(m);
}
document.addEventListener('keydown', (e) => {
  const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  if (e.target.id === 'slider') { e.preventDefault(); setMood(draft.mood + step); }
  if (e.target.id === 'chart' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') { e.preventDefault(); pick(chart.i + step); }
});
for (const type of ['pointerdown', 'pointermove']) {
  $('#view').addEventListener(type, (e) => {
    const svg = e.target.closest?.('#chart');
    if (svg) pick(Math.floor((e.clientX - svg.getBoundingClientRect().left - chart.gutter) / chart.slot));
  });
}
let lastWidth = innerWidth;
addEventListener('resize', () => { if (innerWidth !== lastWidth) { lastWidth = innerWidth; render(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); }); // a new day may have started
addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); render(); } });

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
