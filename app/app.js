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
function money(cents, short, currency = state.settings.currency) {
  const whole = cents % 100 === 0;
  const digits = currency === 'DZD' ? 0 : 2; // centimes aren't used day to day
  return new Intl.NumberFormat(undefined, {
    style: 'currency', currency, minimumFractionDigits: short && whole ? 0 : digits, maximumFractionDigits: digits,
  }).format(cents / 100);
}
const typed = (x) => (x.orig ? money(x.orig.amt, true, x.orig.cur) : ''); // "€12.50" on something entered in euros
const plainAmount = (c) => (c ? (c / 100).toFixed(c % 100 ? 2 : 0) : '');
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
const view = { tab: 'today', money: 'activity', back: 0, range: 30, pick: null };
const ICONS = {
  today: '<path d="M3 15c3-4 6-4 9 0s6 4 9 0M3 20c3-4 6-4 9 0s6 4 9 0"/><circle cx="12" cy="6" r="3"/>',
  money: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M15 15h2"/>',
  mood: '<path d="M4 12h16M7 12V6M12 12v7M17 12V9"/>',
  more: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',
};
const TABS = [['today', 'Today'], ['money', 'Money'], ['mood', 'Mood'], ['more', 'Me']];

function render() {
  const y = scrollY;
  $('#view').innerHTML = { today, money: moneyView, mood: moodView, more }[view.tab]();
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
  const m = L.moneySummary(state, t);
  const cards = [];
  if (onIphone && !installed) {
    cards.push('<div class="note"><h2>Put Tide on your Home Screen first</h2><p>Tap Share, then Add to Home Screen, and open it from there. iPhone keeps the Home Screen app\'s data separate from Safari, so what you log here won\'t follow you.</p></div>');
  }
  if (!state.settings.ready) {
    cards.push('<div class="note"><h2>Set your budget and sleep</h2><p>Three quick answers and the numbers here start to mean something.</p><div><button class="btn main slim" data-act="settings">Set up</button></div></div>');
  }
  for (const s of L.signals(state, t)) {
    const act = s.id === 'spend' ? '<button class="btn slim" data-act="open-wait">Open wait list</button>' : '<button class="btn slim" data-act="care" data-id="' + s.id + '">See my plan</button>';
    cards.push(`<div class="note"><h2>${esc(s.title)}</h2><p>${esc(s.body)}</p><div>${act}</div></div>`);
  }
  const ready = state.wait.filter((w) => w.status === 'waiting' && w.until <= Date.now());
  ready.forEach((w) => cards.push(waitCard(w)));
  const due = m.bills.filter((b) => !b.paid && L.daysBetween(t, b.due) <= 3);
  const backupAge = state.settings.lastBackup ? L.daysBetween(state.settings.lastBackup, t) : null;
  const logged = Object.keys(state.days).length + state.tx.length;
  if (logged >= 15 && (backupAge === null || backupAge >= 30)) {
    cards.push('<div class="note"><h2>Save a backup</h2><p>Everything lives on this phone only. A backup file covers you if it gets lost.</p><div><button class="btn slim" data-act="backup">Save backup</button></div></div>');
  }

  return `<header class="head"><h1>${fmt(t, { weekday: 'long', day: 'numeric', month: 'long' })}</h1></header>
  <button class="gauge" data-act="checkin" style="${gaugeStyle(d ? d.mood : 0)}" aria-label="${d ? `Mood today: ${L.MOOD_WORDS[d.mood]}. Edit check-in` : 'Check in for today'}">
    ${waterHtml}${ticks}
    <span class="says"><span class="plate"><span class="word">${d ? L.MOOD_WORDS[d.mood] : 'How are you?'}</span>${d ? `<br><span class="soft small">${esc(dayFacts(d) || 'Mood saved')}</span>` : ''}</span></span>
    <span class="foot"><span class="pill">${d ? 'Edit check-in' : 'Check in'}</span></span>
  </button>
  <section class="card stack" aria-label="Money">${m.left == null
    ? `<div><h3>Spent since ${short(m.period.start)}</h3><p class="big num">${money(m.spent, true)}</p></div>`
    : `<div><h3>${m.left < 0 ? 'Over budget by' : 'You can spend per day'}</h3><p class="big num">${money(m.left < 0 ? -m.left : m.perDay, true)}</p><p class="soft small">${m.left < 0 ? `New budget starts ${short(L.addDays(m.period.end, 1))}` : `${money(m.left, true)} left until ${short(m.period.end)}${m.billsLeft ? ', bills set aside' : ''}`}</p></div>`}
    <div class="two"><button class="btn main" data-act="spend">Add spending</button><button class="btn" data-act="want">I want to buy…</button></div>
  </section>
  ${cards.join('')}
  ${due.length ? `<section class="stack"><h2>Bills coming up</h2><ul class="list">${due.map(billRow).join('')}</ul></section>` : ''}`;
}

function dayFacts(d) {
  return [d.sleep != null && `${d.sleep} h sleep`, d.energy && `energy ${d.energy}/5`,
    d.meds && { yes: 'meds taken', some: 'some meds', no: 'meds not taken' }[d.meds]].filter(Boolean).join(', ');
}

function billRow(b) {
  const late = !b.paid && b.due < now();
  return `<li class="item"><button data-act="bill" data-id="${esc(b.id)}" style="text-align:left;flex:1;min-height:44px">${esc(b.name)}<small>${money(b.amt)}${b.orig ? ` (${typed(b)})` : ''}, ${b.paid ? 'paid' : `${late ? 'was due' : 'due'} ${dayName(b.due).toLowerCase() === 'today' ? 'today' : short(b.due)}`}</small></button>
    <button class="btn slim" data-act="${b.paid ? 'unpay' : 'pay'}" data-id="${esc(b.id)}">${b.paid ? 'Undo' : 'Mark paid'}</button></li>`;
}

function waitCard(w) {
  const left = w.until - Date.now();
  const hours = Math.ceil(left / 36e5);
  const ready = left <= 0;
  return `<div class="card stack"><div class="row"><div><h2>${esc(w.name)}</h2><p class="soft small">${ready ? 'The wait is over. Still want it?' : `${hours > 36 ? plural(Math.round(hours / 24), 'day') : plural(hours, 'hour')} to go`}</p></div>${w.amt ? `<strong class="num" style="text-align:right">${money(w.amt, true)}${w.orig ? `<br><span class="soft small">${typed(w)}</span>` : ''}</strong>` : ''}</div>
  <div class="two"><button class="btn slim" data-act="skip" data-id="${esc(w.id)}">Let it go</button>${ready ? `<button class="btn slim" data-act="buy" data-id="${esc(w.id)}">Bought it</button>` : `<button class="btn slim" data-act="wait-del" data-id="${esc(w.id)}">Remove</button>`}</div></div>`;
}

function moneyView() {
  let ref = now();
  for (let i = 0; i < view.back; i++) ref = L.addDays(L.periodFor(ref, state.settings.startDay).start, -1);
  const m = L.moneySummary(state, ref);
  const used = state.settings.budget ? Math.min(100, (m.spent / state.settings.budget) * 100) : 0;
  let body = '';
  if (view.money === 'activity') {
    const tx = state.tx.filter((t) => t.date >= m.period.start && t.date <= m.period.end)
      .map((t, i) => [t, i]).sort((a, b) => b[0].date.localeCompare(a[0].date) || b[1] - a[1]).map(([t]) => t);
    const days = [...new Set(tx.map((t) => t.date))];
    const top = m.categories[0]?.[1];
    body = `<div class="row"><button class="link" data-act="older">Earlier</button><span class="small soft">${short(m.period.start)} to ${short(m.period.end)}</span>${view.back ? '<button class="link" data-act="newer">Later</button>' : '<span style="width:44px"></span>'}</div>
    <section class="card stack"><div class="row"><div><h3>Spent</h3><p class="big num">${money(m.spent, true)}</p></div>${m.income ? `<div style="text-align:right"><h3>Came in</h3><p class="num">${money(m.income, true)}</p></div>` : ''}</div>
      ${state.settings.budget ? `<div class="meter" role="img" aria-label="${Math.round((m.spent / state.settings.budget) * 100)}% of budget used"><i style="width:${used}%"></i></div><p class="soft small">of ${money(state.settings.budget, true)}${!view.back && m.billsLeft ? `, with ${money(m.billsLeft, true)} of bills still to pay` : ''}</p>` : '<div><button class="btn slim" data-act="settings">Set a budget</button></div>'}
    </section>
    ${m.categories.length ? `<section class="card stack"><h2>Where it went</h2><div class="bars">${m.categories.map(([c, a]) => `<div><div class="row small"><span>${L.CATEGORY_NAME[c]}</span><span class="num">${money(a, true)}</span></div><div class="meter" aria-hidden="true"><i style="width:${(a / top) * 100}%"></i></div></div>`).join('')}</div></section>` : ''}
    ${days.length ? days.map((d) => `<section class="stack"><h3>${dayName(d)}</h3><ul class="list">${tx.filter((t) => t.date === d).map((t) => `<li><button class="item" data-act="tx" data-id="${esc(t.id)}"><span>${esc(t.note || (t.type === 'in' ? 'Money in' : L.CATEGORY_NAME[t.cat]))}<small>${[t.type === 'in' ? (t.note ? 'Money in' : '') : t.note ? L.CATEGORY_NAME[t.cat] : '', typed(t), t.impulse && 'Impulse buy'].filter(Boolean).join(', ')}</small></span><span class="num">${t.type === 'in' ? '+' : ''}${money(t.amt)}</span></button></li>`).join('')}</ul></section>`).join('') : '<p class="soft">Nothing logged for these dates.</p>'}`;
  } else if (view.money === 'bills') {
    const b = L.moneySummary(state, now()).bills;
    body = `<p class="soft">Unpaid bills are held back from what you can spend, so they can't surprise you.</p>
    ${b.length ? `<ul class="list">${b.map(billRow).join('')}</ul>` : ''}<button class="btn" data-act="bill">Add a bill or subscription</button>`;
  } else {
    const open = state.wait.filter((w) => w.status === 'waiting').sort((a, b) => a.until - b.until);
    const saved = state.wait.filter((w) => w.status === 'skipped').reduce((n, w) => n + w.amt, 0);
    body = `<p class="soft">Park something you want here. It comes back after ${L.waitHours(state, now()) === 72 ? '3 days, longer than usual because things look fast right now' : '24 hours'}, and then you decide.</p>
    ${open.map(waitCard).join('')}<button class="btn" data-act="want">Add something I want</button>
    ${saved ? `<section class="card"><h3>Let go so far</h3><p class="big num">${money(saved, true)}</p></section>` : ''}`;
  }
  return `<header class="head"><h1>Money</h1><button class="btn main slim" data-act="spend">Add</button></header>
  ${seg('money-tab', view.money, [['activity', 'Activity'], ['bills', 'Bills'], ['wait', 'Wait list']], 'Money sections')}${body}`;
}

function moodView() {
  const t = now();
  const dates = Object.keys(state.days).filter((d) => d > L.addDays(t, -view.range) && d <= t).sort().reverse();
  const by = L.spendByMood(state, t, view.range);
  const top = Math.max(1, ...by.map((g) => g.avg));
  const bandName = { low: 'Low days', steady: 'Steady days', high: 'High days' };
  return `<header class="head"><h1>Mood</h1><button class="btn main slim" data-act="checkin">Check in</button></header>
  ${seg('range', view.range, [[14, '2 weeks'], [30, '30 days'], [90, '90 days']], 'Time range')}
  <section class="card"><div class="readout row" id="readout"></div><svg class="chart" id="chart" tabindex="0" role="img" aria-label="Mood, sleep and spending for the last ${view.range} days. Use left and right arrows to read each day. The list below has the same values."></svg></section>
  ${by.length > 1 ? `<section class="card stack"><h2>Everyday spending by mood</h2><div class="bars">${by.map((g) => `<div><div class="row small"><span>${bandName[g.band]} <span class="soft">(${g.n})</span></span><span class="num">${money(g.avg, true)} a day</span></div><div class="meter" aria-hidden="true"><i style="width:${(g.avg / top) * 100}%;background:var(--${g.band})"></i></div></div>`).join('')}</div></section>` : ''}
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
    <li><button class="item" data-act="settings"><span>Settings<small>Budget, currency, sleep, behaviours</small></span><span aria-hidden="true">›</span></button></li>
    <li><button class="item" data-act="backup"><span>Save a backup<small>${state.settings.lastBackup ? `Last saved ${dayName(state.settings.lastBackup)}` : 'Not saved yet'}</small></span><span aria-hidden="true">›</span></button></li>
    <li><label class="item" style="position:relative"><span>Restore a backup<small>Replaces what is in Tide now</small></span><span aria-hidden="true">›</span><input type="file" id="restore" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;width:100%"></label></li>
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
  const spend = L.dailySpend(state);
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
  const mBase = 330, mMax = Math.max(1, ...days.map((d) => spend[d] || 0));
  s += `<text class="t" x="0" y="268">Everyday spending</text><text x="${W}" y="268" text-anchor="end">highest ${esc(money(mMax === 1 ? 0 : mMax, true))}</text>${rule(mBase)}`;
  days.forEach((d, i) => {
    const e = state.days[d];
    if (e) {
      s += e.mood ? bar(i, mid, mid - e.mood * unit, e.mood > 0 ? 'high' : 'low') : `<circle cx="${x(i)}" cy="${mid}" r="${Math.min(4, Math.max(2, bw / 2))}" fill="var(--steady)"/>`;
      if (e.sleep) s += bar(i, sBase, sy(e.sleep), 'steady');
    }
    if (spend[d]) s += bar(i, mBase, mBase - Math.max(2, (spend[d] / mMax) * 50), 'accent');
  });
  const goal = state.settings.sleepTarget;
  s += `<line x1="${gutter}" x2="${W}" y1="${sy(goal)}" y2="${sy(goal)}" stroke="var(--soft)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${W}" y="167" text-anchor="end">dashed line: ${goal} h need</text>`;
  s += `<text x="${gutter}" y="350">${short(days[0])}</text><text x="${W}" y="350" text-anchor="end">Today</text><path id="cross" fill="none" stroke="var(--ink)" opacity=".55"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} 356`); svg.setAttribute('height', 356);
  svg.innerHTML = s;
  chart = { days, x, gutter, slot, spend };
  const at = days.indexOf(view.pick);
  pick(at < 0 ? n - 1 : at);
}
function pick(i) {
  i = Math.max(0, Math.min(chart.days.length - 1, i));
  const d = chart.days[i], e = state.days[d];
  view.pick = d; chart.i = i;
  const cx = chart.x(i);
  $('#cross').setAttribute('d', `M${cx} 22V146M${cx} 176V238M${cx} 276V330`); // gaps leave the strip titles readable
  $('#readout').innerHTML = `<div aria-live="polite"><strong>${dayName(d)}: ${e ? `${L.MOOD_WORDS[e.mood]} (${signed(e.mood)})` : 'no check-in'}</strong><p class="soft small">${esc([e?.sleep != null && `${e.sleep} h sleep`, `${money(chart.spend[d] || 0, true)} spent`].filter(Boolean).join(', '))}</p></div><button class="btn slim" data-act="checkin" data-id="${d}">${e ? 'Edit' : 'Fill in'}</button>`;
}

// ---------- sheets ----------
const dlg = $('#sheet');
function sheet(title, body, { form, save, extra = '' } = {}) {
  const tag = form ? 'form' : 'div';
  dlg.innerHTML = `<${tag} class="sheet" ${form ? `data-form="${form}" novalidate` : ''}><div class="head"><h2 id="sheet-title">${esc(title)}</h2><button type="button" class="link" data-act="close">Close</button></div>${body}<div class="foot-bar">${form ? `<p class="error" role="alert"></p><button class="btn main" id="save">${save || 'Save'}</button>` : ''}${extra}</div></${tag}>`;
  showRate();
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
const close = () => { if (dlg.open) dlg.close(); };
const fail = (text) => { $('.error', dlg).textContent = text; };
const chips = (name, opts, on, { multi, even } = {}) => `<div class="chips ${even ? 'even' : ''}">${opts.map(([v, n]) => `<label><input type="${multi ? 'checkbox' : 'radio'}" name="${name}" value="${esc(v)}" ${(multi ? on.includes(v) : String(on) === String(v)) ? 'checked' : ''}><span>${esc(n)}</span></label>`).join('')}</div>`;
const group = (label, inner) => `<fieldset><legend>${label}</legend>${inner}</fieldset>`;
const field = (label, inner, hint) => `<label class="field"><span>${label}</span>${inner}${hint ? `<small>${hint}</small>` : ''}</label>`;
const toggle = (name, label, on) => `<label class="switch"><span>${label}</span><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><i></i></label>`;
// An amount, with a currency switch when there is a second currency.
function amountBox(x = {}, label = 'Amount') {
  const { currency: main, second, rate } = state.settings;
  const cur = x.orig?.cur || main;
  const all = [...new Set([main, second, cur].filter(Boolean))];
  const box = field(all.length > 1 ? label : `${label} (${main})`, `<input class="amount num" name="amt" inputmode="decimal" autocomplete="off" placeholder="0" value="${plainAmount(x.orig ? x.orig.amt : x.amt)}">`);
  if (all.length < 2) return box;
  return `<div class="stack">${box}${chips('cur', all.map((c) => [c, c]), cur, { even: true })}
    <div id="rate-row" ${cur === main ? 'hidden' : ''}>${field('<span id="rate-label"></span>', `<input name="rate" inputmode="decimal" autocomplete="off" value="${x.orig?.rate || rate || ''}">`, 'Use the rate you really get. Tide remembers it for next time.')}</div>
    <p class="soft num" id="converted" aria-live="polite"></p></div>`;
}
function readAmount(f) {
  const { currency: main } = state.settings;
  const amt = L.parseAmount(f.get('amt')), cur = f.get('cur') || main, rate = L.parseRate(f.get('rate'));
  if (!amt) return { error: 'Type an amount, like 12.50.' };
  if (cur !== main && !rate) return { error: `Type what 1 ${cur} is worth in ${main}.` };
  return L.toMain(amt, cur, main, rate) || { error: 'That amount is too big or too small to convert.' };
}
function showRate() {
  const row = $('#rate-row', dlg);
  if (!row) return;
  const { currency: main } = state.settings;
  const f = new FormData($('form', dlg)), cur = f.get('cur');
  row.hidden = cur === main;
  if (cur !== main) $('#rate-label').textContent = `1 ${cur} in ${main}`;
  const r = readAmount(f);
  $('#converted').textContent = r.orig ? `= ${money(r.amt, true)}` : '';
}
// The latest rate for the second currency becomes the one offered next time.
const keepRate = (s, m) => { if (m.orig && m.orig.cur === s.settings.second) s.settings.rate = m.orig.rate; };
const setMoney = (x, m) => { x.amt = m.amt; if (m.orig) x.orig = m.orig; else delete x.orig; return x; };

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

function spendSheet(t = {}, from) {
  sheet(t.id ? 'Edit entry' : 'Add spending', `
    ${chips('type', [['out', 'Spent'], ['in', 'Came in']], t.type || 'out', { even: true })}
    ${amountBox(t)}
    ${group('Category', chips('cat', L.CATEGORIES, t.cat || 'groceries'))}
    ${field('What was it? (optional)', `<input name="note" maxlength="200" autocomplete="off" value="${esc(t.note)}">`)}
    ${field('Day', `<input type="date" name="date" value="${t.date || now()}" max="${now()}">`)}
    ${toggle('impulse', 'It was an impulse buy', t.impulse)}
    <input type="hidden" name="id" value="${esc(t.id)}"><input type="hidden" name="from" value="${esc(from)}">`,
  { form: 'spend', extra: t.id ? '<button type="button" class="btn danger" data-act="tx-del">Delete entry</button>' : '' });
  if (!t.id) $('[name=amt]', dlg).focus();
}
function wantSheet() {
  const h = L.waitHours(state, now());
  sheet('I want to buy…', `<p>Park it for ${h === 72 ? '3 days' : '24 hours'}. If you still want it then, it's a decision and not an impulse.</p>
    ${field('What is it?', '<input name="name" maxlength="100" autocomplete="off">')}${amountBox({}, 'Price')}`, { form: 'want', save: 'Start the wait' });
  $('[name=name]', dlg).focus();
}
function billSheet(b = {}) {
  sheet(b.id ? 'Edit bill' : 'Add a bill', `${field('Name', `<input name="name" maxlength="100" autocomplete="off" value="${esc(b.name)}">`)}${amountBox(b, 'Monthly amount')}
    ${field('Day of the month it\'s due', `<input name="day" inputmode="numeric" autocomplete="off" value="${b.day || ''}">`, 'In shorter months, 31 means the last day.')}
    ${group('Category', chips('cat', L.CATEGORIES, b.cat || 'subs'))}<input type="hidden" name="id" value="${esc(b.id)}">`,
  { form: 'bill', extra: b.id ? '<button type="button" class="btn danger" data-act="bill-del">Delete bill</button>' : '' });
}
function settingsSheet() {
  const s = state.settings;
  const locked = state.tx.length + state.bills.length + state.wait.length > 0;
  const options = (on) => L.CURRENCIES.map((c) => `<option ${c === on ? 'selected' : ''}>${c}</option>`).join('');
  sheet('Settings', `${field('Main currency', `<select name="currency" ${locked ? 'disabled' : ''}>${options(s.currency)}</select>`, locked ? 'Fixed, because you already have amounts saved in it.' : 'Totals and your budget are shown in this one.')}
    ${field('Second currency', `<select name="second"><option value="">None</option>${options(s.second)}</select>`, 'You can pick it on any amount.')}
    ${field('What 1 of the second is worth in the main one', `<input name="rate" inputmode="decimal" autocomplete="off" value="${s.rate || ''}">`, 'Use the rate you really get. Changing it only affects new entries.')}
    ${field('Monthly budget', `<input name="budget" inputmode="decimal" autocomplete="off" value="${plainAmount(s.budget)}">`, 'Everything you can spend in a month, bills included. Leave empty for no budget.')}
    ${field('Budget starts on day', `<input name="startDay" inputmode="numeric" autocomplete="off" value="${s.startDay}">`, 'Use your payday if you like, from 1 to 28.')}
    ${field('Hours of sleep you need', `<input name="sleepTarget" inputmode="decimal" autocomplete="off" value="${s.sleepTarget}">`, 'Tide compares your nights to this.')}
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
async function backup() {
  const t = now();
  const file = new File([JSON.stringify({ ...state, settings: { ...state.settings, lastBackup: t } })], `tide-backup-${t}.json`, { type: 'application/json' });
  try {
    if (onIphone && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
    }
    change((s) => { s.settings.lastBackup = t; }, 'Backup file made');
  } catch (e) { if (e.name !== 'AbortError') toast('The backup didn\'t save. Try again.'); }
}
async function restore(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  try {
    const next = L.normalize(JSON.parse(await file.text()));
    change((s) => Object.assign(s, next), `Restored ${plural(Object.keys(next.days).length, 'check-in')} and ${next.tx.length} money entries`, true);
  } catch { toast('That file isn\'t a Tide backup.'); }
}

// ---------- actions ----------
const byId = (arr, id) => arr.find((x) => x.id === id);
const drop = (key, id) => (s) => { s[key] = s[key].filter((x) => x.id !== id); };
const formId = () => $('[name=id]', dlg).value;

const actions = {
  tab(id) { view.tab = id; view.back = 0; render(); scrollTo(0, 0); $('#view').focus({ preventScroll: true }); },
  'money-tab'(id) { view.money = id; render(); },
  range(id) { view.range = Number(id); view.pick = null; render(); },
  older() { view.back++; render(); }, newer() { view.back--; render(); },
  'open-wait'() { view.money = 'wait'; actions.tab('money'); },
  close, undo() { const u = undo; undo = null; $('#toast').innerHTML = ''; u?.(); },
  checkin: (id) => checkin(id || now()),
  mood: (id) => setMood(draft.mood + Number(id)),
  sleep(id) { draft.sleep = draft.sleep == null ? state.settings.sleepTarget : Math.max(0, Math.min(24, draft.sleep + Number(id))); draft.dirty = true; showDraft(); },
  'day-del'() { const d = draft.date; close(); change((s) => { delete s.days[d]; }, 'Check-in deleted', true); },
  spend: () => spendSheet(), tx: (id) => spendSheet(byId(state.tx, id)),
  'tx-del'() { const id = formId(); close(); change(drop('tx', id), 'Entry deleted', true); },
  want: wantSheet,
  skip(id) { change((s) => { byId(s.wait, id).status = 'skipped'; }, 'Let go', true); },
  'wait-del'(id) { change(drop('wait', id), 'Removed', true); },
  buy(id) { const w = byId(state.wait, id); spendSheet({ amt: w.amt, orig: w.orig, note: w.name, cat: 'shopping' }, id); },
  bill: (id) => billSheet(id ? byId(state.bills, id) : {}),
  'bill-del'() { const id = formId(); close(); change(drop('bills', id), 'Bill deleted', true); },
  pay(id) {
    const b = byId(state.bills, id), t = now();
    change((s) => { s.tx.push({ id: uid(), type: 'out', amt: b.amt, cat: b.cat, note: b.name, date: t, impulse: false, billId: id, billPeriod: L.periodFor(t, s.settings.startDay).start, ...(b.orig ? { orig: b.orig } : {}) }); }, `${b.name} paid`, true);
  },
  unpay(id) { const p = L.periodFor(now(), state.settings.startDay).start; change((s) => { s.tx = s.tx.filter((t) => !(t.billId === id && t.billPeriod === p)); }, 'Marked as not paid'); },
  settings: settingsSheet, plan: planSheet, care: careSheet, backup, share: shareSummary, summary: () => summarySheet(false),
  erase() { sheet('Erase everything?', '<p>This deletes every check-in, money entry, bill and your plan from this phone. It can\'t be undone unless you have a backup.</p>', { extra: '<button class="btn" data-act="backup">Save a backup first</button><button class="btn danger" data-act="erase-yes">Erase everything</button>' }); },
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
  spend(f) {
    const m = readAmount(f);
    if (m.error) return fail(m.error);
    if (!L.isDate(f.get('date')) || f.get('date') > now()) return fail('Pick a day up to today.');
    const id = f.get('id'), from = f.get('from');
    const t = { type: f.get('type'), cat: f.get('cat') || 'other', note: f.get('note').trim(), date: f.get('date'), impulse: !!f.get('impulse') };
    change((s) => {
      if (id) setMoney(Object.assign(byId(s.tx, id), t), m); else { s.tx.push(setMoney({ id: uid(), ...t }, m)); keepRate(s, m); }
      if (from) byId(s.wait, from).status = 'bought';
    }, `${money(m.amt, true)} saved`, true);
    close();
  },
  want(f) {
    const name = f.get('name').trim();
    if (!name) return fail('Give it a name.');
    const m = f.get('amt').trim() ? readAmount(f) : { amt: 0 }; // the price is optional
    if (m.error) return fail(m.error);
    change((s) => { s.wait.push(setMoney({ id: uid(), name, until: Date.now() + L.waitHours(state, now()) * 36e5, status: 'waiting' }, m)); keepRate(s, m); }, 'Parked in your wait list', true);
    close();
  },
  bill(f) {
    const name = f.get('name').trim(), m = readAmount(f), day = Number(f.get('day')), id = f.get('id');
    if (!name) return fail('Give the bill a name.');
    if (m.error) return fail(m.error);
    if (!Number.isInteger(day) || day < 1 || day > 31) return fail('Type a day from 1 to 31.');
    const b = { name, day, cat: f.get('cat') || 'other' };
    change((s) => { if (id) setMoney(Object.assign(byId(s.bills, id), b), m); else { s.bills.push(setMoney({ id: uid(), ...b }, m)); keepRate(s, m); } }, 'Bill saved');
    close();
  },
  settings(f) {
    const text = f.get('budget').trim(), budget = text ? L.parseAmount(text) : null;
    const currency = f.get('currency') || state.settings.currency, second = f.get('second') || null;
    const rate = second ? L.parseRate(f.get('rate')) : null;
    if (second === currency) return fail('Pick two different currencies, or set the second to None.');
    if (second && f.get('rate').trim() && !rate) return fail('Type the rate as a number, like 1.25, or leave it empty.');
    const startDay = Number(f.get('startDay')), sleepTarget = Number(f.get('sleepTarget').replace(',', '.'));
    if (text && !budget) return fail('Type the budget as a number, like 1500, or leave it empty.');
    if (!Number.isInteger(startDay) || startDay < 1 || startDay > 28) return fail('The budget start day goes from 1 to 28.');
    if (!(sleepTarget >= 4 && sleepTarget <= 12)) return fail('Sleep goes from 4 to 12 hours.');
    const behaviours = [...new Set(f.get('behaviours').split('\n').map((b) => b.trim().slice(0, 40)).filter(Boolean))].slice(0, 40);
    change((s) => { Object.assign(s.settings, { ready: true, currency, second, rate, budget, startDay, sleepTarget, meds: !!f.get('meds'), behaviours }); }, 'Settings saved');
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
  if (e.target.name === 'cur') showRate();
  if (e.target.name === 'second') $('[name=rate]', dlg).value = ''; // a rate belongs to one currency
  if (!e.target.closest('[data-form=checkin]')) return;
  if (e.target.name === 'date') { if (L.isDate(e.target.value) && e.target.value <= now()) checkin(e.target.value, draft.dirty && !state.days[draft.date] ? readCheckin() : null); } else draft.dirty = true;
});
dlg.addEventListener('input', (e) => { if (['amt', 'rate'].includes(e.target.name)) showRate(); });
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
