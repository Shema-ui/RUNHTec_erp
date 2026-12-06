// Fleet payments, receipts, expenses and the monthly report.
const express = require('express');
const pool = require('../../db');
const { genId } = require('../../idGen');
const { wrap, ValidationError } = require('../../fleet/http');
const v = require('../../fleet/validate');
const { withTransaction, auditFleet } = require('../../fleet/db');
const { lockRider, allocateCredit, riderBalance } = require('../../fleet/obligations');
const { todayKigali, monthRange, toCsv } = require('../../fleet/rules');

const router = express.Router();
const METHODS = ['mtn_momo', 'airtel_money', 'cash', 'bank'];
const EXPENSE_CATS = ['fuel', 'repair', 'servicing', 'spare_parts', 'insurance', 'gps_subscription', 'other'];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rwf = (n) => `RWF ${Number(n).toLocaleString('en-US')}`;

// ---------- Payments ----------

router.get(
  '/api/fleet/payments',
  wrap(async (req, res) => {
    const params = [];
    let where = '1=1';
    const riderId = v.str(req.query.rider_id);
    if (riderId) {
      where += ' AND p.rider_id = ?';
      params.push(v.id(riderId, 'Rider'));
    }
    const [rows] = await pool.query(
      `SELECT p.id, p.rider_id, r.full_name AS rider_name, p.amount, p.paid_on, p.method, p.reference, p.notes
       FROM fleet_payments p JOIN fleet_riders r ON r.id = p.rider_id
       WHERE ${where}
       ORDER BY p.paid_on DESC, p.id DESC LIMIT 300`,
      params
    );
    res.json({ payments: rows.map((p) => ({ ...p, amount: Number(p.amount) })) });
  })
);

// Records a payment and applies it to the oldest open charges, all in one transaction.
router.post(
  '/api/fleet/payments',
  wrap(async (req, res) => {
    const body = req.body || {};
    const riderId = v.id(body.rider_id, 'Rider');
    const amount = v.money(body.amount, 'Amount');
    const paidOn = v.requiredDate(v.str(body.paid_on) || todayKigali(), 'Payment date');
    const method = v.oneOf(v.str(body.method), METHODS, 'Payment method');
    const reference = v.optionalText(body.reference, 'Reference', 80);
    if (method !== 'cash' && !reference) {
      throw new ValidationError('A transaction reference is required for mobile money and bank payments.');
    }
    const notes = v.optionalText(body.notes, 'Notes', 255);
    const id = genId();

    const allocated = await withTransaction(async (conn) => {
      if (!(await lockRider(conn, riderId))) throw new ValidationError('Rider not found.', 404);
      await conn.query('INSERT INTO fleet_payments SET ?', [
        { id, rider_id: riderId, amount, paid_on: paidOn, method, reference, notes, recorded_by: req.user.id },
      ]);
      const applied = await allocateCredit(conn, riderId);
      await auditFleet(conn, req.user, 'recorded payment for', 'fleet rider', riderId, { amount, method, reference });
      return applied;
    });
    res.status(201).json({ id, allocated, balance: await riderBalance(pool, riderId) });
  })
);

// Printable receipt. The page has no scripts, and a strict Content-Security-Policy.
router.get(
  '/api/fleet/payments/:id/receipt',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Payment');
    const [[p]] = await pool.query(
      `SELECT p.*, r.full_name, r.phone FROM fleet_payments p JOIN fleet_riders r ON r.id = p.rider_id WHERE p.id = ?`,
      [id]
    );
    if (!p) throw new ValidationError('Payment not found.', 404);
    const balance = await riderBalance(pool, p.rider_id);
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Receipt ${esc(p.id)}</title>
<style>body{font-family:Arial,sans-serif;max-width:620px;margin:32px auto;color:#111}h1{font-size:20px}table{width:100%;border-collapse:collapse}td{padding:6px 4px;border-bottom:1px solid #ddd}td:first-child{color:#555;width:40%}.amt{font-size:22px;font-weight:bold}</style>
</head><body>
<h1>RUNHTec Fleet: payment receipt</h1>
<table>
<tr><td>Receipt no.</td><td>${esc(p.id)}</td></tr>
<tr><td>Date</td><td>${esc(String(p.paid_on).slice(0, 10))}</td></tr>
<tr><td>Rider</td><td>${esc(p.full_name)} (${esc(p.phone)})</td></tr>
<tr><td>Method</td><td>${esc(p.method.replace('_', ' '))}</td></tr>
<tr><td>Reference</td><td>${esc(p.reference || '-')}</td></tr>
<tr><td>Amount received</td><td class="amt">${esc(rwf(p.amount))}</td></tr>
<tr><td>Balance after this payment</td><td>${esc(balance > 0 ? `${rwf(balance)} owed` : balance < 0 ? `${rwf(-balance)} credit` : 'Settled')}</td></tr>
</table>
<p style="color:#555;font-size:12px">Printed ${esc(todayKigali())}. Keep this receipt for your records.</p>
</body></html>`);
  })
);

// ---------- Expenses ----------

function cleanExpense(src) {
  const motorcycleId = v.str(src.motorcycle_id);
  const receiptId = v.str(src.receipt_file_id);
  return {
    expense_date: v.requiredDate(src.expense_date, 'Expense date'),
    category: v.oneOf(v.str(src.category), EXPENSE_CATS, 'Category'),
    amount: v.money(src.amount, 'Amount'),
    description: v.requiredText(src.description, 'Description', 255),
    motorcycle_id: motorcycleId ? v.id(motorcycleId, 'Motorcycle') : null,
    receipt_file_id: receiptId ? v.id(receiptId, 'Receipt') : null,
  };
}

async function assertReceiptExists(receiptId) {
  if (!receiptId) return;
  const [[row]] = await pool.query('SELECT id FROM files WHERE id = ?', [receiptId]);
  if (!row) throw new ValidationError('The receipt file could not be found. Upload it again.', 400);
}

router.get(
  '/api/fleet/expenses',
  wrap(async (req, res) => {
    const params = [];
    let where = '1=1';
    const from = v.optionalDate(req.query.from, 'From date');
    const to = v.optionalDate(req.query.to, 'To date');
    if (from) { where += ' AND e.expense_date >= ?'; params.push(from); }
    if (to) { where += ' AND e.expense_date <= ?'; params.push(to); }
    const [rows] = await pool.query(
      `SELECT e.id, e.expense_date, e.category, e.amount, e.description, e.motorcycle_id,
              m.registration_no, e.receipt_file_id
       FROM fleet_expenses e LEFT JOIN fleet_motorcycles m ON m.id = e.motorcycle_id
       WHERE ${where} ORDER BY e.expense_date DESC, e.id DESC LIMIT 500`,
      params
    );
    res.json({ expenses: rows.map((e) => ({ ...e, amount: Number(e.amount) })) });
  })
);

router.post(
  '/api/fleet/expenses',
  wrap(async (req, res) => {
    const data = cleanExpense(req.body || {});
    await assertReceiptExists(data.receipt_file_id);
    const id = genId();
    await withTransaction(async (conn) => {
      await conn.query('INSERT INTO fleet_expenses SET ?', [{ ...data, id, recorded_by: req.user.id }]);
      await auditFleet(conn, req.user, 'recorded expense', 'fleet expense', id, { category: data.category, amount: data.amount });
    });
    res.status(201).json({ id });
  })
);

// Expenses are corrected, never deleted, so the log keeps the original.
router.put(
  '/api/fleet/expenses/:id',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Expense');
    const data = cleanExpense(req.body || {});
    await assertReceiptExists(data.receipt_file_id);
    await withTransaction(async (conn) => {
      const [result] = await conn.query('UPDATE fleet_expenses SET ? WHERE id = ?', [data, id]);
      if (!result.affectedRows) throw new ValidationError('Expense not found.', 404);
      await auditFleet(conn, req.user, 'corrected expense', 'fleet expense', id, { amount: data.amount });
    });
    res.json({ id });
  })
);

// ---------- Monthly report ----------

router.get(
  '/api/fleet/reports/monthly',
  wrap(async (req, res) => {
    const month = v.str(req.query.month) || todayKigali().slice(0, 7);
    const range = monthRange(month);
    if (!range) throw new ValidationError('Month must look like 2026-03.');

    const [[income]] = await pool.query(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM fleet_payments WHERE paid_on BETWEEN ? AND ?',
      [range.start, range.end]
    );
    const [[charged]] = await pool.query(
      'SELECT COALESCE(SUM(amount), 0) AS total FROM fleet_obligations WHERE period_start BETWEEN ? AND ?',
      [range.start, range.end]
    );
    const [byCategory] = await pool.query(
      `SELECT category, COALESCE(SUM(amount), 0) AS total FROM fleet_expenses
       WHERE expense_date BETWEEN ? AND ? GROUP BY category ORDER BY total DESC`,
      [range.start, range.end]
    );
    const [[maint]] = await pool.query(
      'SELECT COALESCE(SUM(cost), 0) AS total FROM fleet_maintenance WHERE service_date BETWEEN ? AND ?',
      [range.start, range.end]
    );
    const expenses = byCategory.reduce((sum, r) => sum + Number(r.total), 0) + Number(maint.total);
    const summary = {
      month,
      income: Number(income.total),
      charged: Number(charged.total),
      expenses_by_category: byCategory.map((r) => ({ category: r.category, total: Number(r.total) })),
      maintenance_cost: Number(maint.total),
      total_expenses: expenses,
      net: Number(income.total) - expenses,
    };

    if (v.str(req.query.format) === 'csv') {
      const rows = [
        ['Month', month],
        ['Income received', summary.income],
        ['Charged to riders (every 2 days)', summary.charged],
        ['Maintenance cost', summary.maintenance_cost],
        ['Total expenses (incl. maintenance)', summary.total_expenses],
        ['Net', summary.net],
        [],
        ['Category', 'Amount'],
        ...summary.expenses_by_category.map((c) => [c.category, c.total]),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="fleet-${month}.csv"`);
      return res.send(toCsv(rows));
    }
    res.json(summary);
  })
);

module.exports = router;
