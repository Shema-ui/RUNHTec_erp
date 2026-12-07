// Fleet business rules: billing pairs, daily rate, payment allocation, dates and CSV safety.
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

test('pairStart groups Mon-Tue, Wed-Thu and Fri-Sat, and gives Sunday no pair', () => {
  assert.equal(rules.pairStart('2026-12-07'), '2026-12-07'); // Mon
  assert.equal(rules.pairStart('2026-12-08'), '2026-12-07'); // Tue
  assert.equal(rules.pairStart('2026-12-09'), '2026-12-09'); // Wed
  assert.equal(rules.pairStart('2026-12-10'), '2026-12-09'); // Thu
  assert.equal(rules.pairStart('2026-12-11'), '2026-12-11'); // Fri
  assert.equal(rules.pairStart('2026-12-12'), '2026-12-11'); // Sat
  assert.equal(rules.pairStart('2026-12-13'), null); // Sun
});

test('a full pair is RWF 12,000 at RWF 6,000 a day', () => {
  assert.equal(rules.DAILY_RATE, 6000);
  assert.deepEqual(rules.billingPeriods('2026-12-07', null, '2026-12-07', 6000), [
    { period_start: '2026-12-07', due_date: '2026-12-07', amount: 12000 },
  ]);
});

test('Sunday is never charged', () => {
  assert.equal(rules.isSunday('2026-12-06'), true);
  // Starts on Sunday, so only the Monday-Tuesday pair is billed, due Monday.
  assert.deepEqual(rules.billingPeriods('2026-12-06', null, '2026-12-08', 6000), [
    { period_start: '2026-12-07', due_date: '2026-12-07', amount: 12000 },
  ]);
  // A Sunday on its own belongs to no pair.
  assert.deepEqual(rules.billingPeriods('2026-12-13', null, '2026-12-13', 6000), []);
});

test('pairs are billed in full once they have started, and not repeated later', () => {
  // Today is Mon 7 Dec: the Mon-Tue pair is billed now, even though Tuesday has not come.
  const first = rules.billingPeriods('2026-12-07', null, '2026-12-07', 6000);
  // Later, the same pair is still listed once with the same amount.
  const later = rules.billingPeriods('2026-12-07', null, '2026-12-12', 6000);
  assert.equal(first[0].amount, 12000);
  assert.equal(later.filter((p) => p.period_start === '2026-12-07').length, 1);
  assert.deepEqual(later.map((p) => p.period_start), ['2026-12-07', '2026-12-09', '2026-12-11']);
});

test('a hire that starts on a Tuesday bills only that Tuesday for its first pair', () => {
  assert.deepEqual(rules.billingPeriods('2026-12-08', null, '2026-12-08', 6000), [
    { period_start: '2026-12-07', due_date: '2026-12-08', amount: 6000 },
  ]);
});

test('a hire that ends on a Monday bills only that Monday for its last pair', () => {
  assert.deepEqual(rules.billingPeriods('2026-12-07', '2026-12-07', '2026-12-30', 6000), [
    { period_start: '2026-12-07', due_date: '2026-12-07', amount: 6000 },
  ]);
  // Ended before the first day: nothing is billed.
  assert.deepEqual(rules.billingPeriods('2026-12-07', '2026-12-06', '2026-12-30', 6000), []);
});

test('planAllocations applies money to the oldest charges first and never over-applies', () => {
  const open = [
    { id: 'o1', owed: 12000 },
    { id: 'o2', owed: 12000 },
  ];
  const steps = rules.planAllocations(open, 18000);
  assert.deepEqual(steps, [
    { obligation_id: 'o1', amount: 12000 },
    { obligation_id: 'o2', amount: 6000 },
  ]);
  assert.equal(steps.reduce((s, x) => s + x.amount, 0), 18000);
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
