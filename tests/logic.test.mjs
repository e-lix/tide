import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../app/logic.js';

const T = '2026-12-23';
const day = (o) => ({ mood: 0, sleep: null, energy: null, focus: null, irrit: null, anx: null, meds: null, tags: [], note: '', ...o });
const out = (date, amt, o = {}) => ({ id: date + amt, type: 'out', amt, cat: 'other', note: '', date, impulse: false, ...o });

test('amounts typed the European and American way', () => {
  for (const [s, v] of [['12', 1200], ['12,5', 1250], ['12.50', 1250], ['1.234,50', 123450], ['1,234.50', 123450], ['1.234', 123400], ['€ 9', 900], ['0,99', 99], ['', null], ['0', null], ['-5', null], ['abc', null]]) {
    assert.equal(L.parseAmount(s), v, s);
  }
});
test('dates', () => {
  assert.equal(L.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(L.daysBetween('2026-03-28', '2026-03-30'), 2);
  assert.equal(L.isDate('2026-02-30'), false);
  assert.equal(L.lastDays(T, 3).join(), '2026-12-21,2026-12-22,2026-12-23');
});
test('budget month can start on payday', () => {
  assert.deepEqual(L.periodFor(T, 1), { start: '2026-12-01', end: '2026-12-31' });
  assert.deepEqual(L.periodFor(T, 25), { start: '2026-11-25', end: '2026-12-24' });
  assert.deepEqual(L.periodFor('2027-01-03', 25), { start: '2026-12-25', end: '2027-01-24' });
});
test('a bill on the 31st lands on the last day of a short month', () => {
  assert.equal(L.billDate(L.periodFor('2027-02-10', 1), 31), '2027-02-28');
  assert.equal(L.billDate(L.periodFor(T, 25), 3), '2026-12-03');
});
test('money left holds back unpaid bills', () => {
  const s = L.freshState();
  s.settings.budget = 100000;
  s.bills = [{ id: 'r', name: 'Rent', amt: 40000, day: 1, cat: 'home' }, { id: 'n', name: 'Net', amt: 3000, day: 28, cat: 'home' }];
  s.tx = [out('2026-12-01', 40000, { billId: 'r', billPeriod: '2026-12-01' }), out('2026-12-10', 12000), out('2026-11-30', 9999), { ...out('2026-12-05', 5000), type: 'in' }];
  const m = L.moneySummary(s, T);
  assert.equal(m.spent, 52000); assert.equal(m.income, 5000); assert.equal(m.billsLeft, 3000);
  assert.equal(m.left, 45000); assert.equal(m.daysLeft, 9); assert.equal(m.perDay, 5000);
});
test('overspending never shows a negative daily amount', () => {
  const s = L.freshState(); s.settings.budget = 100; s.tx = [out(T, 500)];
  assert.equal(L.moneySummary(s, T).perDay, 0); assert.equal(L.moneySummary(s, T).left, -400);
});
test('up signal needs short sleep as well as high mood', () => {
  const s = L.freshState();
  s.days = { '2026-12-22': day({ mood: 3, sleep: 5 }), [T]: day({ energy: 5, sleep: 6 }) };
  assert.deepEqual(L.signals(s, T).map((x) => x.id), ['up']);
  assert.equal(L.waitHours(s, T), 72);
  s.days[T].sleep = 8;
  assert.deepEqual(L.signals(s, T), []); assert.equal(L.waitHours(s, T), 24);
});
test('low and meds signals', () => {
  const s = L.freshState();
  L.lastDays(T, 5).forEach((d) => { s.days[d] = day({ mood: -3, meds: 'no' }); });
  assert.deepEqual(L.signals(s, T).map((x) => x.id), ['down', 'meds']);
  s.settings.meds = false;
  assert.deepEqual(L.signals(s, T).map((x) => x.id), ['down']);
});
test('spending signal waits for two weeks of history and ignores bills', () => {
  const s = L.freshState();
  s.tx = L.lastDays(T, 10).map((d) => out(d, 1000)); s.tx.push(out(T, 90000));
  assert.deepEqual(L.signals(s, T), []);
  s.tx = L.lastDays(T, 25).map((d) => out(d, 1000)); s.tx.push(out(T, 90000, { billId: 'r', billPeriod: '2026-12-01' }));
  assert.deepEqual(L.signals(s, T), []);
  s.tx.push(out(T, 5000));
  assert.deepEqual(L.signals(s, T).map((x) => x.id), ['spend']);
});
test('spend by mood needs three days per group', () => {
  const s = L.freshState();
  L.lastDays(T, 5).forEach((d, i) => { s.days[d] = day({ mood: i < 3 ? 3 : 0 }); s.tx.push(out(d, (i + 1) * 100)); });
  assert.deepEqual(L.spendByMood(s, T, 30), [{ band: 'high', n: 3, avg: 200 }]);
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
  assert.throws(() => L.normalize({ hello: 1 })); assert.throws(() => L.normalize(null));
});
test('euro amounts are stored in dinars with the rate that was used', () => {
  assert.deepEqual(L.toMain(1250, 'EUR', 'DZD', 250), { amt: 312500, orig: { cur: 'EUR', amt: 1250, rate: 250 } });
  assert.deepEqual(L.toMain(50000, 'DZD', 'DZD', null), { amt: 50000, orig: null });
  assert.equal(L.toMain(1250, 'EUR', 'DZD', null), null);
  assert.equal(L.toMain(1, 'DZD', 'EUR', 0.004), null);
  for (const [t, v] of [['250', 250], ['151,75', 151.75], ['0.004', 0.004], ['', null], ['0', null], ['-3', null], ['x', null]]) assert.equal(L.parseRate(t), v, t);
});
test('older saves: new defaults only when no money was logged', () => {
  const old = L.freshState(); delete old.settings.second; delete old.settings.rate; old.settings.currency = 'EUR';
  old.days[T] = day({ mood: 1 });
  let n = L.normalize(JSON.parse(JSON.stringify(old)));
  assert.deepEqual([n.settings.currency, n.settings.second, n.days[T].mood], ['DZD', 'EUR', 1]);
  old.tx = [out(T, 500)]; n = L.normalize(JSON.parse(JSON.stringify(old)));
  assert.deepEqual([n.settings.currency, n.settings.second], ['EUR', null]);
});
