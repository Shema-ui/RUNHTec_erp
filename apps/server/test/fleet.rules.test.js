// Fleet business rules: charging weeks, payment allocation, dates and CSV safety.
// Run with: node --test test/fleet.rules.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/fleet/rules');

test('monthRange returns the first and last day of a month', () => {
  assert.deepEqual(rules.monthRange('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(rules.monthRange('2026-12'), { start: '2026-12-01', end: '2026-12-31' });
  assert.equal(rules.monthRange('2026-13'), null);
  assert.equal(rules.monthRange('next month'), null);
});

test('csvCell guards against spreadsheet formulas and quotes values with commas', () => {
  // A leading "=" gets an apostrophe, and the quote characters are doubled inside the cell.
  assert.equal(rules.csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(rules.csvCell('=1+1'), "'=1+1");
  assert.equal(rules.csvCell('Kigali, Rwanda'), '"Kigali, Rwanda"');
  assert.equal(rules.csvCell(null), '');
  assert.equal(rules.csvCell(5000), '5000');
});

test('toCsv starts with a byte-order mark and uses CRLF line endings', () => {
  const out = rules.toCsv([['a', 1], ['b', 2]]);
  assert.equal(out.charCodeAt(0), 0xfeff);
  assert.ok(out.includes('a,1\r\nb,2\r\n'));
});

test('chargeablePeriods charges every 2 days from the start date, up to today', () => {
  assert.deepEqual(rules.chargeablePeriods('2026-12-02', null, '2026-12-02'), ['2026-12-02']);
  assert.deepEqual(rules.chargeablePeriods('2026-12-02', null, '2026-12-06'), ['2026-12-02', '2026-12-04', '2026-12-06']);
  // A period that has not started yet is not charged.
  assert.deepEqual(rules.chargeablePeriods('2026-12-02', null, '2026-12-03'), ['2026-12-02']);
});

test('chargeablePeriods stops at the end date', () => {
  assert.deepEqual(rules.chargeablePeriods('2026-12-02', '2026-12-05', '2026-12-30'), ['2026-12-02', '2026-12-04']);
  // Ended before the first period: nothing is charged.
  assert.deepEqual(rules.chargeablePeriods('2026-12-02', '2026-12-01', '2026-12-30'), []);
});

test('a 2-day period is RWF 12,000 at RWF 6,000 a day, with no charge on Sundays', () => {
  assert.equal(rules.DAILY_RATE, 6000);
  assert.equal(rules.isSunday('2026-12-06'), true); // Sunday
  assert.equal(rules.isSunday('2026-12-07'), false); // Monday
  // Mon + Tue
  assert.equal(rules.periodCharge('2026-12-07', 6000, null), 12000);
  // Sun + Mon: the Sunday is free
  assert.equal(rules.periodCharge('2026-12-06', 6000, null), 6000);
  // Sat + Sun: the Sunday is free
  assert.equal(rules.periodCharge('2026-12-05', 6000, null), 6000);
});

test('periodCharge does not charge days after the end date', () => {
  assert.equal(rules.periodCharge('2026-12-07', 6000, '2026-12-07'), 6000);
  assert.equal(rules.periodCharge('2026-12-07', 6000, '2026-12-06'), 0);
});

test('contract fingerprint changes when the text changes', () => {
  const { contractHash, hashToken, newPortalToken } = require('../src/fleet/contracts');
  assert.equal(contractHash('abc'), contractHash('abc'));
  assert.notEqual(contractHash('abc'), contractHash('abd'));
  assert.equal(contractHash('abc').length, 64);
  const token = newPortalToken();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.notEqual(hashToken(token), token);
});

test('planAllocations applies money to the oldest charges first and never over-applies', () => {
  const open = [
    { id: 'o1', owed: 35000 },
    { id: 'o2', owed: 35000 },
  ];
  const steps = rules.planAllocations(open, 50000);
  assert.deepEqual(steps, [
    { obligation_id: 'o1', amount: 35000 },
    { obligation_id: 'o2', amount: 15000 },
  ]);
  const total = steps.reduce((s, x) => s + x.amount, 0);
  assert.equal(total, 50000);
});
