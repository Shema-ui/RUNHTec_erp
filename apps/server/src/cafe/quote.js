// Pure rules for Avelou Cafe quotations: input checks, totals and status. No database access,
// so these can be tested on their own.
const { ValidationError } = require('../fleet/http');

const PREFIX = 'AVL-Q';
const STATUSES = ['draft', 'sent', 'accepted', 'declined'];
const CURRENCIES = ['RWF', 'UGX', 'USD', 'EUR', 'KES', 'TZS'];
const MAX = 1e10;

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

function amount(v, label, max = MAX) {
  const s = String(v ?? '').trim();
  const n = s === '' ? 0 : Number(s);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new ValidationError(`${label} must be a number between 0 and ${max.toLocaleString('en-US')}.`);
  return round2(n);
}

function cleanItems(list) {
  const rows = (Array.isArray(list) ? list : []).filter((i) => String(i?.description || '').trim());
  if (!rows.length) throw new ValidationError('Add at least one item to the quotation.');
  if (rows.length > 200) throw new ValidationError('A quotation can have at most 200 items.');
  return rows.map((i, n) => {
    const quantity = amount(i.quantity, `Quantity on line ${n + 1}`, 1000000);
    if (!quantity) throw new ValidationError(`Enter a quantity on line ${n + 1}.`);
    const unit_price = amount(i.unit_price, `Price on line ${n + 1}`);
    return { description: String(i.description).trim().slice(0, 500), quantity, unit_price, amount: round2(quantity * unit_price) };
  });
}

// The discount comes off first and tax is charged on what is left, in the order the quotation shows them.
function totals(items, discount, rate) {
  const subtotal = round2(items.reduce((s, i) => s + i.amount, 0));
  const discount_amount = amount(discount, 'Discount');
  if (subtotal > MAX) throw new ValidationError('The quotation total is too large.');
  if (discount_amount > subtotal) throw new ValidationError('The discount cannot be more than the subtotal.');
  const tax_rate = amount(rate, 'Tax', 100);
  const tax_amount = round2(((subtotal - discount_amount) * tax_rate) / 100);
  return { subtotal, discount_amount, tax_rate, tax_amount, total: round2(subtotal - discount_amount + tax_amount) };
}

// A sent quotation past its date is shown as expired. It is worked out when read, so extending the date reopens it.
const shownStatus = (q, today) => (q.status === 'sent' && q.valid_until && String(q.valid_until) < today ? 'expired' : q.status);

module.exports = { PREFIX, STATUSES, CURRENCIES, amount, cleanItems, totals, shownStatus };
