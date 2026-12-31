const test = require('node:test');
const assert = require('node:assert');
const { cleanItems, totals, shownStatus } = require('../src/cafe/quote');

test('line amounts are worked out by the server, and empty lines are dropped', () => {
  const items = cleanItems([{ description: ' Lunch ', quantity: '40', unit_price: '4500', amount: 1 }, { description: '' }]);
  assert.deepStrictEqual(items, [{ description: 'Lunch', quantity: 40, unit_price: 4500, amount: 180000 }]);
});

test('tax is charged on the subtotal, as on RUNHTec quotations', () => {
  assert.deepStrictEqual(totals([{ amount: 180000 }], 30000, 18), {
    subtotal: 180000, discount_amount: 30000, tax_rate: 18, tax_amount: 32400, total: 182400,
  });
});

test('bad input is refused', () => {
  assert.throws(() => cleanItems([]), /at least one item/);
  assert.throws(() => cleanItems([{ description: 'x', quantity: 0, unit_price: 1 }]), /quantity on line 1/);
  assert.throws(() => cleanItems([{ description: 'x', quantity: 1, unit_price: -1 }]), /Price on line 1/);
  assert.throws(() => cleanItems([{ description: 'x', quantity: 'abc', unit_price: 1 }]), /Quantity on line 1/);
  assert.throws(() => totals([{ amount: 100 }], 101, 0), /discount/);
});

test('only a sent quotation past its date is expired', () => {
  assert.equal(shownStatus({ status: 'sent', valid_until: '2026-12-30' }, '2026-12-31'), 'expired');
  assert.equal(shownStatus({ status: 'sent', valid_until: '2026-12-31' }, '2026-12-31'), 'sent');
  assert.equal(shownStatus({ status: 'accepted', valid_until: '2026-12-30' }, '2026-12-31'), 'accepted');
});
