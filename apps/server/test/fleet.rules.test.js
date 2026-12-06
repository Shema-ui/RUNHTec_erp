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

test('chargeableWeeks charges the whole start week up to the current week', () => {
  // Wed 2 Dec 2026 starts in the week of Mon 30 Nov. Today is Sun 6 Dec, still that week.
  assert.deepEqual(rules.chargeableWeeks('2026-12-02', null, '2026-12-06'), ['2026-11-30']);
  // Today is Mon 7 Dec, a new week, so one more charge.
  assert.deepEqual(rules.chargeableWeeks('2026-12-02', null, '2026-12-07'), ['2026-11-30', '2026-12-07']);
});

test('chargeableWeeks stops at the week of the end date', () => {
  assert.deepEqual(rules.chargeableWeeks('2026-12-02', '2026-12-10', '2026-12-30'), ['2026-11-30', '2026-12-07']);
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
