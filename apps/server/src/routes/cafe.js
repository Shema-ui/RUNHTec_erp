// Avelou Cafe: a separate business with its own customers, menu items and quotations (cafe_* tables).
// Mounted at /api/cafe. Nothing here reads or writes RUNHTec's own records.
const express = require('express');
const pool = require('../db');
const { genId } = require('../idGen');
const { requireAuth } = require('../auth');
const { requireCafe, isAdmin } = require('../cafe/access');
const { PREFIX, STATUSES, CURRENCIES, amount, cleanItems, totals, shownStatus } = require('../cafe/quote');
const { nextNumber } = require('../jobs');
const { todayKigali } = require('../fleet/rules');
const { wrap, ValidationError } = require('../fleet/http');
const { withTransaction, auditFleet: audit } = require('../fleet/db');
const v = require('../fleet/validate');

const router = express.Router();
router.use(requireAuth, requireCafe);

const text = (val, label, max) => v.optionalText(val, label, max) || '';
const email = (val) => {
  const s = text(val, 'Email', 200);
  if (s && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(s)) throw new ValidationError(`“${s}” doesn’t look like an email address.`);
  return s;
};
const currency = (val) => v.oneOf(val || 'RWF', CURRENCIES, 'Currency');

async function mustFind(conn, table, id, label) {
  const [[row]] = await conn.query(`SELECT * FROM ${table} WHERE id = ?`, [v.id(id, label)]);
  if (!row) throw new ValidationError(`${label} was not found.`, 404);
  return row;
}

// ---------- Cafe details ----------

const settingsOut = (s) => ({ ...s, tax_rate: Number(s.tax_rate) });

router.get('/settings', wrap(async (req, res) => {
  const [[s]] = await pool.query("SELECT * FROM cafe_settings WHERE id = 'avelou'");
  res.json(settingsOut(s));
}));

router.patch('/settings', wrap(async (req, res) => {
  if (!isAdmin(req.user)) throw new ValidationError('Only an administrator can change the cafe details.', 403);
  const b = req.body || {};
  const logo = v.str(b.logo);
  if (logo && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(logo)) throw new ValidationError('The logo must be a PNG or JPG picture.');
  if (logo.length > 1500000) throw new ValidationError('The logo picture is too large. Use a smaller one.');
  const color = v.str(b.brand_color) || '#5A1420';
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new ValidationError('The colour is not valid.');
  const data = {
    name: v.requiredText(b.name, 'Name', 120),
    tagline: text(b.tagline, 'Tagline', 200),
    address: text(b.address, 'Address', 300),
    phone: text(b.phone, 'Phone', 60),
    email: email(b.email),
    website: text(b.website, 'Website', 200),
    tin: text(b.tin, 'TIN', 60),
    logo: logo || null,
    brand_color: color,
    currency: currency(b.currency),
    tax_rate: amount(b.tax_rate, 'Tax', 100),
    valid_days: v.whole(b.valid_days, 'Days a quotation stays valid', 1, 365),
    next_steps: v.optionalText(b.next_steps, 'What happens next', 5000),
    terms: v.optionalText(b.terms, 'Terms', 5000),
    footer: text(b.footer, 'Footer', 300),
  };
  await withTransaction(async (conn) => {
    await conn.query("UPDATE cafe_settings SET ? WHERE id = 'avelou'", [data]);
    await audit(conn, req.user, 'Updated', 'Avelou Cafe', 'details');
  });
  const [[s]] = await pool.query("SELECT * FROM cafe_settings WHERE id = 'avelou'");
  res.json(settingsOut(s));
}));

// ---------- Customers ----------

const customerIn = (b) => ({
  name: v.requiredText(b.name, 'Customer name', 200),
  company: text(b.company, 'Company', 200),
  phone: text(b.phone, 'Phone', 60),
  email: email(b.email),
  address: text(b.address, 'Address', 300),
  notes: text(b.notes, 'Notes', 1000),
});

router.get('/customers', wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT c.*, (SELECT COUNT(*) FROM cafe_quotations q WHERE q.customer = c.id) AS quotations
     FROM cafe_customers c ORDER BY c.name`
  );
  res.json({ customers: rows });
}));

router.post('/customers', wrap(async (req, res) => {
  const data = { id: genId(), ...customerIn(req.body || {}) };
  await withTransaction(async (conn) => {
    await conn.query('INSERT INTO cafe_customers SET ?', [data]);
    await audit(conn, req.user, 'Created', 'Avelou Cafe customer', data.name);
  });
  res.status(201).json(data);
}));

router.patch('/customers/:id', wrap(async (req, res) => {
  const data = customerIn(req.body || {});
  await withTransaction(async (conn) => {
    const row = await mustFind(conn, 'cafe_customers', req.params.id, 'Customer');
    await conn.query('UPDATE cafe_customers SET ? WHERE id = ?', [data, row.id]);
    await audit(conn, req.user, 'Updated', 'Avelou Cafe customer', data.name);
  });
  res.json({ id: req.params.id, ...data });
}));

// Their quotations stay, with the customer's details as they were when written.
router.delete('/customers/:id', wrap(async (req, res) => {
  await withTransaction(async (conn) => {
    const row = await mustFind(conn, 'cafe_customers', req.params.id, 'Customer');
    await conn.query('UPDATE cafe_quotations SET customer = NULL WHERE customer = ?', [row.id]);
    await conn.query('DELETE FROM cafe_customers WHERE id = ?', [row.id]);
    await audit(conn, req.user, 'Deleted', 'Avelou Cafe customer', row.name);
  });
  res.status(204).end();
}));

// ---------- Menu items ----------

const itemIn = (b) => ({
  name: v.requiredText(b.name, 'Item name', 200),
  category: text(b.category, 'Category', 80),
  price: amount(b.price, 'Price'),
});

router.get('/items', wrap(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, category, price FROM cafe_items ORDER BY category, name');
  res.json({ items: rows.map((r) => ({ ...r, price: Number(r.price) })) });
}));

router.post('/items', wrap(async (req, res) => {
  const data = { id: genId(), ...itemIn(req.body || {}) };
  await withTransaction(async (conn) => {
    await conn.query('INSERT INTO cafe_items SET ?', [data]);
    await audit(conn, req.user, 'Created', 'Avelou Cafe item', data.name, { price: data.price });
  });
  res.status(201).json(data);
}));

router.patch('/items/:id', wrap(async (req, res) => {
  const data = itemIn(req.body || {});
  await withTransaction(async (conn) => {
    const row = await mustFind(conn, 'cafe_items', req.params.id, 'Item');
    await conn.query('UPDATE cafe_items SET ? WHERE id = ?', [data, row.id]);
    await audit(conn, req.user, 'Updated', 'Avelou Cafe item', data.name, { price: data.price });
  });
  res.json({ id: req.params.id, ...data });
}));

router.delete('/items/:id', wrap(async (req, res) => {
  await withTransaction(async (conn) => {
    const row = await mustFind(conn, 'cafe_items', req.params.id, 'Item');
    await conn.query('DELETE FROM cafe_items WHERE id = ?', [row.id]);
    await audit(conn, req.user, 'Deleted', 'Avelou Cafe item', row.name);
  });
  res.status(204).end();
}));

// ---------- Quotations ----------

function quoteOut(q) {
  const out = { ...q, status: shownStatus(q, todayKigali()) };
  for (const k of ['subtotal', 'discount_amount', 'tax_rate', 'tax_amount', 'total']) out[k] = Number(q[k]);
  if (typeof q.items === 'string') out.items = JSON.parse(q.items);
  return out;
}

function quoteIn(b) {
  const items = cleanItems(b.items);
  return {
    bill_to_name: v.requiredText(b.bill_to_name, 'Customer name', 200),
    bill_to_company: text(b.bill_to_company, 'Company', 200),
    bill_to_phone: text(b.bill_to_phone, 'Phone', 60),
    bill_to_email: email(b.bill_to_email),
    bill_to_address: text(b.bill_to_address, 'Address', 300),
    event_date: v.optionalDate(b.event_date, 'Event date'),
    guests: v.optionalWhole(b.guests, 'Number of guests', 1, 100000),
    valid_until: v.optionalDate(b.valid_until, 'Valid until'),
    currency: currency(b.currency),
    ...totals(items, b.discount_amount, b.tax_rate),
    items: JSON.stringify(items),
    notes: v.optionalText(b.notes, 'Notes', 5000),
    terms: v.optionalText(b.terms, 'Terms', 5000),
  };
}

// The chosen customer, or a new one made from what was typed on the quotation.
async function customerFor(conn, wantedId, data) {
  if (v.str(wantedId)) return (await mustFind(conn, 'cafe_customers', wantedId, 'Customer')).id;
  const [[same]] = await conn.query('SELECT id FROM cafe_customers WHERE name = ? AND phone = ? LIMIT 1', [data.bill_to_name, data.bill_to_phone]);
  if (same) return same.id;
  const id = genId();
  await conn.query('INSERT INTO cafe_customers SET ?', [{
    id, name: data.bill_to_name, company: data.bill_to_company, phone: data.bill_to_phone, email: data.bill_to_email, address: data.bill_to_address,
  }]);
  return id;
}

router.get('/quotations', wrap(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, number, customer, bill_to_name, bill_to_company, event_date, valid_until, currency, total, status, created
     FROM cafe_quotations ORDER BY created DESC, number DESC`
  );
  const today = todayKigali();
  res.json({ quotations: rows.map((q) => ({ ...q, total: Number(q.total), status: shownStatus(q, today) })) });
}));

router.get('/quotations/:id', wrap(async (req, res) => {
  res.json(quoteOut(await mustFind(pool, 'cafe_quotations', req.params.id, 'Quotation')));
}));

router.post('/quotations', wrap(async (req, res) => {
  const b = req.body || {};
  const data = quoteIn(b);
  const id = genId();
  // Two people saving at the same moment can be given the same number: the second one takes the next.
  for (let attempt = 1; ; attempt += 1) {
    const number = await nextNumber('cafe_quotations', 'number', PREFIX);
    try {
      await withTransaction(async (conn) => {
        const customer = await customerFor(conn, b.customer, data);
        await conn.query('INSERT INTO cafe_quotations SET ?', [{
          id, number, ...data, customer, created_by: req.user.id, created_by_name: req.user.name || req.user.email || '',
        }]);
        await audit(conn, req.user, 'Created', 'Avelou Cafe quotation', number, { total: data.total });
      });
      break;
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY' || attempt >= 5) throw err;
    }
  }
  res.status(201).json(quoteOut(await mustFind(pool, 'cafe_quotations', id, 'Quotation')));
}));

router.patch('/quotations/:id', wrap(async (req, res) => {
  const b = req.body || {};
  const data = quoteIn(b);
  await withTransaction(async (conn) => {
    const row = await mustFind(conn, 'cafe_quotations', req.params.id, 'Quotation');
    const customer = await customerFor(conn, b.customer, data);
    await conn.query('UPDATE cafe_quotations SET ? WHERE id = ?', [{ ...data, customer }, row.id]);
    await audit(conn, req.user, 'Updated', 'Avelou Cafe quotation', row.number, { total: data.total });
  });
  res.json(quoteOut(await mustFind(pool, 'cafe_quotations', req.params.id, 'Quotation')));
}));

router.patch('/quotations/:id/status', wrap(async (req, res) => {
  const status = v.oneOf(req.body?.status, STATUSES, 'Status');
  await withTransaction(async (conn) => {
    const row = await mustFind(conn, 'cafe_quotations', req.params.id, 'Quotation');
    await conn.query('UPDATE cafe_quotations SET status = ? WHERE id = ?', [status, row.id]);
    await audit(conn, req.user, 'Updated', 'Avelou Cafe quotation', row.number, { status });
  });
  res.json(quoteOut(await mustFind(pool, 'cafe_quotations', req.params.id, 'Quotation')));
}));

// Only drafts can be deleted, so a number a customer has seen is never given to someone else.
router.delete('/quotations/:id', wrap(async (req, res) => {
  await withTransaction(async (conn) => {
    const row = await mustFind(conn, 'cafe_quotations', req.params.id, 'Quotation');
    if (row.status !== 'draft') throw new ValidationError('Only draft quotations can be deleted. Mark this one as declined instead.');
    await conn.query('DELETE FROM cafe_quotations WHERE id = ?', [row.id]);
    await audit(conn, req.user, 'Deleted', 'Avelou Cafe quotation', row.number);
  });
  res.status(204).end();
}));

// Errors are answered here, with messages written for the user.
router.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ message: 'There is already an item with this name.' });
  if (err.expose && err.status) return res.status(err.status).json({ message: err.message });
  console.error('[cafe]', err);
  return res.status(500).json({ message: 'Something went wrong in Avelou Cafe. Please try again.' });
});

module.exports = router;
