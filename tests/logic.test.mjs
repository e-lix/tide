import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../app/logic.js';

const T = '2026-12-23';
const day = (o) => ({ mood: 0, sleep: null, energy: null, focus: null, irrit: null, anx: null, meds: null, tags: [], note: '', ...o });
const out = (date, amt, o = {}) => ({ id: date + amt, type: 'out', amt, cat: 'other', note: '', date, impulse: false, ...o });

test('dates', () => {
  assert.equal(L.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(L.daysBetween('2026-03-28', '2026-03-30'), 2);
  assert.equal(L.isDate('2026-02-30'), false);
  assert.equal(L.lastDays(T, 3).join(), '2026-12-21,2026-12-22,2026-12-23');
});
test('up signal needs short sleep as well as high mood', () => {
  const s = L.freshState();
  s.days = { '2026-12-22': day({ mood: 3, sleep: 5 }), [T]: day({ energy: 5, sleep: 6 }) };
  assert.deepEqual(L.signals(s, T).map((x) => x.id), ['up']);
  s.days[T].sleep = 8;
  assert.deepEqual(L.signals(s, T), []);
});
test('low and meds signals', () => {
  const s = L.freshState();
  L.lastDays(T, 5).forEach((d) => { s.days[d] = day({ mood: -3, meds: 'no' }); });
  assert.deepEqual(L.signals(s, T).map((x) => x.id), ['down', 'meds']);
  s.settings.meds = false;
  assert.deepEqual(L.signals(s, T).map((x) => x.id), ['down']);
});
test('clinic summary leaves notes out unless asked', () => {
  const s = L.freshState(); s.days[T] = day({ mood: 2, sleep: 7.5, tags: ['Restless'], note: 'private thing' });
  assert.ok(!L.clinicSummary(s, T, 30, false).includes('private thing'));
  assert.ok(L.clinicSummary(s, T, 30, true).includes('private thing'));
  assert.ok(L.clinicSummary(s, T, 30, false).includes('Restless: 1 day'));
  assert.ok(L.clinicSummary(L.freshState(), T, 30, true).includes('0 of 30'));
});
test('backups: round trip, junk dropped, foreign files refused', () => {
  const s = L.freshState(); s.days[T] = day({ mood: -1, sleep: 7 }); s.tx = [out(T, 100), out(T, 250000, { orig: { cur: 'EUR', amt: 1000, rate: 250 } })];
  s.wait = [{ id: 'w', name: 'Lamp', amt: 100, until: 5, status: 'waiting' }]; s.bills = [{ id: 'b', name: 'Net', amt: 5, day: 3, cat: 'home' }];
  assert.deepEqual(L.normalize(JSON.parse(JSON.stringify(s))), s);
  const bad = JSON.parse(JSON.stringify(s));
  bad.tx.push({ amt: '<b>', date: T }, null, { amt: 5, date: 'x' }); bad.days['nope'] = { mood: 1 }; bad.days['2026-12-01'] = { mood: 99 };
  assert.deepEqual(L.normalize(bad), s);
  assert.throws(() => L.normalize({ hello: 1 })); assert.throws(() => L.normalize(null)); assert.throws(() => L.normalize({ app: 'douro', v: 1, settings: {} }));
});
test('older saves: new defaults only when no money was logged', () => {
  const old = L.freshState(); delete old.settings.second; delete old.settings.rate; old.settings.currency = 'EUR';
  old.days[T] = day({ mood: 1 });
  let n = L.normalize(JSON.parse(JSON.stringify(old)));
  assert.deepEqual([n.settings.currency, n.settings.second, n.days[T].mood], ['DZD', 'EUR', 1]);
  old.tx = [out(T, 500)]; n = L.normalize(JSON.parse(JSON.stringify(old)));
  assert.deepEqual([n.settings.currency, n.settings.second], ['EUR', null]);
});
test('money file: every record, nothing about mood, and Tide refuses to restore it', () => {
  const s = L.freshState(); s.days[T] = day({ mood: -4, note: 'secret' }); s.plan.up = 'secret'; s.settings.budget = 500; s.settings.meds = true;
  s.tx = [out(T, 100)]; s.bills = [{ id: 'b', name: 'Net', amt: 5, day: 3, cat: 'home' }]; s.wait = [{ id: 'w', name: 'Lamp', amt: 100, until: 5, status: 'waiting' }];
  const f = JSON.parse(JSON.stringify(L.moneyOnly(s)));
  assert.deepEqual([f.tx, f.bills, f.wait, f.settings.budget], [s.tx, s.bills, s.wait, 500]);
  assert.ok(!/secret|mood|meds|behaviours|sleep/.test(JSON.stringify(f)));
  assert.throws(() => L.normalize(f));
});
