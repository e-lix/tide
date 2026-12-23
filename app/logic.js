// Pure functions only: no DOM, no storage. Tested by tests/logic.test.mjs.

// Money moved to its own app, Douro. These lists only help keep records made before that intact.
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'MAD', 'CAD', 'CHF', 'DZD', 'AED', 'SEK', 'AUD'];

export const CATEGORIES = [
  ['groceries', 'Groceries'], ['eating', 'Eating out'], ['transport', 'Transport'],
  ['home', 'Home'], ['health', 'Health'], ['fun', 'Fun'], ['shopping', 'Shopping'],
  ['subs', 'Subscriptions'], ['other', 'Other'],
];
export const CATEGORY_NAME = Object.fromEntries(CATEGORIES);

export const DEFAULT_BEHAVIOURS = [
  'Racing thoughts', 'Restless', 'Hyperfocus', 'Overcommitted', 'Argued',
  'Stayed up late', 'Skipped meals', 'Kept to myself', 'Alcohol', 'Spent on impulse', 'Moved my body', 'Saw people',
];

export const MOOD_WORDS = {
  '-5': 'Lowest', '-4': 'Very low', '-3': 'Low', '-2': 'Down', '-1': 'A bit down', 0: 'Steady',
  1: 'A bit up', 2: 'Up', 3: 'High', 4: 'Very high', 5: 'Highest',
};

export const freshState = () => ({
  v: 1,
  settings: {
    ready: false, currency: 'DZD', second: 'EUR', rate: null, budget: null, startDay: 1, sleepTarget: 8, meds: true,
    behaviours: [...DEFAULT_BEHAVIOURS], lastBackup: null, moneySaved: null,
  },
  plan: { up: '', down: '', helps: '', name: '', phone: '' },
  tx: [], days: {}, wait: [], bills: [],
});

// ---------- dates (local calendar days as YYYY-MM-DD) ----------
const pad = (n) => String(n).padStart(2, '0');
export const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const utc = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => fromUtc(utc(iso) + n * 864e5);
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && !Number.isNaN(utc(s)) && fromUtc(utc(s)) === s;
export const lastDays = (today, n) => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

// ---------- patterns ----------
export function signals(state, today) {
  const out = [];
  const { sleepTarget } = state.settings;
  const recent = (n) => lastDays(today, n).map((d) => state.days[d]).filter(Boolean);
  const isUp = (d) => d.mood >= 2 || d.energy >= 4;

  const four = recent(4);
  const upShort = four.filter((d) => isUp(d) && d.sleep != null && d.sleep <= sleepTarget - 1.5);
  if (upShort.length >= 2) {
    out.push({
      id: 'up', title: 'Up, on short sleep',
      body: `${upShort.length} of your last ${four.length} check-ins had high mood or energy with less sleep than you need. If that matches your early signs, tonight's sleep is the thing to protect.`,
    });
  }

  const seven = recent(7);
  const down = seven.filter((d) => d.mood <= -2);
  if (down.length >= 5) {
    out.push({
      id: 'down', title: 'Low for most of the week',
      body: `${down.length} of your last ${seven.length} check-ins were down or lower. That's worth telling someone who knows you, or your care team.`,
    });
  }

  if (state.settings.meds) {
    const three = recent(3).filter((d) => d.meds);
    const missed = three.filter((d) => d.meds === 'no').length;
    if (missed >= 2) {
      out.push({
        id: 'meds', title: 'Meds missed more than once',
        body: `Marked as not taken on ${missed} of your last ${three.length} check-ins. Your pharmacist or prescriber can tell you how to pick them back up safely. Don't double a dose to catch up unless they say so.`,
      });
    }
  }

  return out;
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export const moodBand = (m) => (m <= -2 ? 'low' : m >= 2 ? 'high' : 'steady');

export function clinicSummary(state, today, range, withNotes) {
  const dates = lastDays(today, range).filter((d) => state.days[d]);
  const rows = dates.map((d) => state.days[d]);
  const lines = [`Mood summary, ${addDays(today, 1 - range)} to ${today}`, `Checked in on ${rows.length} of ${range} days`];
  if (!rows.length) return lines.join('\n');
  const vals = (k) => rows.map((r) => r[k]).filter((v) => v != null);
  const one = (n) => (Math.round(n * 10) / 10).toString();
  const moods = vals('mood');
  const count = (b) => moods.filter((m) => moodBand(m) === b).length;
  const sign = (n) => (n > 0 ? `+${n}` : String(n));
  lines.push('', 'Mood (scale -5 to +5)',
    `Average ${one(mean(moods))}, range ${sign(Math.min(...moods))} to ${sign(Math.max(...moods))}`,
    `Low days (-2 or below): ${count('low')}`, `Steady days: ${count('steady')}`, `High days (+2 or above): ${count('high')}`);
  const sleep = vals('sleep');
  if (sleep.length) lines.push('', 'Sleep', `Average ${one(mean(sleep))} h, range ${Math.min(...sleep)} to ${Math.max(...sleep)} h`);
  for (const [k, name, scale] of [['energy', 'Energy', '1 to 5'], ['focus', 'Focus', '1 to 5'], ['irrit', 'Irritability', '0 to 3'], ['anx', 'Anxiety', '0 to 3']]) {
    const v = vals(k);
    if (v.length) lines.push(`${name} (${scale}): average ${one(mean(v))} over ${v.length} days`);
  }
  const meds = vals('meds');
  if (state.settings.meds && meds.length) {
    const c = (x) => meds.filter((m) => m === x).length;
    lines.push('', 'Medication', `Taken ${c('yes')}, partly ${c('some')}, not taken ${c('no')} (of ${meds.length} days marked)`);
  }
  const tags = {};
  rows.forEach((r) => r.tags.forEach((t) => { tags[t] = (tags[t] || 0) + 1; }));
  const top = Object.entries(tags).sort((a, b) => b[1] - a[1]);
  if (top.length) lines.push('', 'Marked behaviours', ...top.map(([t, n]) => `${t}: ${n} ${n === 1 ? 'day' : 'days'}`));
  if (withNotes) {
    const notes = dates.filter((d) => state.days[d].note);
    if (notes.length) lines.push('', 'Notes', ...notes.map((d) => `${d} (${sign(state.days[d].mood)}): ${state.days[d].note}`));
  }
  return lines.join('\n');
}

// The records made before money moved, in the shape Douro reads. No mood, notes or plan.
export const moneyOnly = ({ v, settings: s, tx, bills, wait }) => ({
  v, kind: 'money', settings: { ready: s.ready, currency: s.currency, second: s.second, rate: s.rate, budget: s.budget, startDay: s.startDay },
  days: {}, tx, bills, wait,
});

// ---------- loading saved data and backups ----------
const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v, lo, hi) => (typeof v === 'number' && v >= lo && v <= hi ? v : null);
const int = (v, lo, hi) => (Number.isInteger(v) ? num(v, lo, hi) : null);
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const CAP = 1e12;

// Rebuilds a clean state from anything. Throws when it isn't a Tide file at all,
// or when it is the money file, which would replace every check-in with nothing.
export function normalize(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1 || !raw.settings || raw.kind === 'money' || raw.app) throw new Error('not a Tide backup');
  const s = freshState();
  const r = raw.settings;
  // Saved before two currencies existed, and no money logged yet: use the new defaults.
  const untouched = r.second === undefined && !r.ready && ![raw.tx, raw.bills, raw.wait].some((x) => list(x).length);
  const currency = CURRENCIES.includes(r.currency) && !untouched ? r.currency : untouched ? s.settings.currency : 'EUR';
  const second = untouched ? s.settings.second : CURRENCIES.includes(r.second) && r.second !== currency ? r.second : null;
  s.settings = {
    ready: !!r.ready,
    currency, second, rate: second ? num(r.rate, 1e-9, 1e6) : null,
    budget: int(r.budget, 1, CAP),
    startDay: int(r.startDay, 1, 28) ?? 1,
    sleepTarget: num(r.sleepTarget, 4, 12) ?? 8,
    meds: r.meds !== false,
    behaviours: Array.isArray(r.behaviours)
      ? [...new Set(r.behaviours.map((b) => str(b, 40).trim()).filter(Boolean))].slice(0, 40) : s.settings.behaviours,
    lastBackup: isDate(r.lastBackup) ? r.lastBackup : null,
    moneySaved: isDate(r.moneySaved) ? r.moneySaved : null,
  };
  for (const k of Object.keys(s.plan)) s.plan[k] = str(raw.plan?.[k]);
  const cat = (c) => (CATEGORY_NAME[c] ? c : 'other');
  const orig = (o) => (o && CURRENCIES.includes(o.cur) && int(o.amt, 1, CAP) && num(o.rate, 1e-9, 1e6)
    ? { orig: { cur: o.cur, amt: o.amt, rate: o.rate } } : {});
  s.tx = list(raw.tx).filter((t) => isDate(t.date) && int(t.amt, 1, CAP)).map((t) => ({
    id: str(t.id, 60), type: t.type === 'in' ? 'in' : 'out', amt: t.amt, cat: cat(t.cat), note: str(t.note, 200),
    date: t.date, impulse: !!t.impulse, ...orig(t.orig),
    ...(t.billId ? { billId: str(t.billId, 60), billPeriod: isDate(t.billPeriod) ? t.billPeriod : null } : {}),
  }));
  for (const [d, x] of Object.entries(raw.days || {})) {
    if (!isDate(d) || !x || int(x.mood, -5, 5) === null) continue;
    s.days[d] = {
      mood: x.mood, sleep: num(x.sleep, 0, 24), energy: int(x.energy, 1, 5), focus: int(x.focus, 1, 5),
      irrit: int(x.irrit, 0, 3), anx: int(x.anx, 0, 3), meds: ['yes', 'some', 'no'].includes(x.meds) ? x.meds : null,
      tags: Array.isArray(x.tags) ? x.tags.map((t) => str(t, 40)).filter(Boolean).slice(0, 40) : [], note: str(x.note),
    };
  }
  s.wait = list(raw.wait).filter((w) => num(w.until, 0, 1e15) !== null).map((w) => ({
    id: str(w.id, 60), name: str(w.name, 100), amt: int(w.amt, 1, CAP) ?? 0, until: w.until,
    status: ['bought', 'skipped'].includes(w.status) ? w.status : 'waiting', ...orig(w.orig),
  }));
  s.bills = list(raw.bills).filter((b) => int(b.amt, 1, CAP) && int(b.day, 1, 31)).map((b) => ({
    id: str(b.id, 60), name: str(b.name, 100), amt: b.amt, day: b.day, cat: cat(b.cat), ...orig(b.orig),
  }));
  return s;
}
