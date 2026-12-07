// Charges and payment allocation for riders. Every change to money runs in a transaction
// that locks the rider row first, so two payments (or two generation runs) for one rider cannot interleave.
const pool = require('../db');
const { genId } = require('../idGen');
const { withTransaction } = require('./db');
const { todayKigali, chargeablePeriods, periodCharge, planAllocations } = require('./rules');

async function lockRider(conn, riderId) {
  const [rows] = await conn.query('SELECT id FROM fleet_riders WHERE id = ? FOR UPDATE', [riderId]);
  return rows.length > 0;
}

// Unpaid charges for a rider, oldest first.
async function openObligations(conn, riderId) {
  const [rows] = await conn.query(
    `SELECT o.id, o.period_start, o.due_date, o.amount - COALESCE(SUM(a.amount), 0) AS owed
     FROM fleet_obligations o
     LEFT JOIN fleet_payment_allocations a ON a.obligation_id = o.id
     WHERE o.rider_id = ?
     GROUP BY o.id, o.period_start, o.due_date, o.amount
     HAVING owed > 0
     ORDER BY o.period_start, o.id`,
    [riderId]
  );
  return rows.map((r) => ({ id: r.id, period_start: r.period_start, due_date: r.due_date, owed: Number(r.owed) }));
}

// Payments that still have money not applied to any charge, oldest first.
async function paymentsWithCredit(conn, riderId) {
  const [rows] = await conn.query(
    `SELECT p.id, p.amount - COALESCE(SUM(pa.amount), 0) AS leftover
     FROM fleet_payments p
     LEFT JOIN fleet_payment_allocations pa ON pa.payment_id = p.id
     WHERE p.rider_id = ?
     GROUP BY p.id, p.amount, p.paid_on
     HAVING leftover > 0
     ORDER BY p.paid_on, p.id`,
    [riderId]
  );
  return rows.map((r) => ({ id: r.id, leftover: Number(r.leftover) }));
}

// Applies unallocated payment money to the oldest open charges. Returns the amount applied.
// Must run inside a transaction that holds the rider lock.
async function allocateCredit(conn, riderId) {
  const open = await openObligations(conn, riderId);
  if (open.length === 0) return 0;
  const credits = await paymentsWithCredit(conn, riderId);
  let total = 0;
  for (const p of credits) {
    for (const step of planAllocations(open, p.leftover)) {
      await conn.query(
        'INSERT INTO fleet_payment_allocations (id, payment_id, obligation_id, amount) VALUES (?, ?, ?, ?)',
        [genId(), p.id, step.obligation_id, step.amount]
      );
      open.find((o) => o.id === step.obligation_id).owed -= step.amount;
      total += step.amount;
    }
  }
  return total;
}

// Charged minus paid. Positive means the rider owes money. Negative means credit.
async function riderBalance(conn, riderId) {
  const [[row]] = await conn.query(
    `SELECT (SELECT COALESCE(SUM(amount), 0) FROM fleet_obligations WHERE rider_id = ?)
          - (SELECT COALESCE(SUM(amount), 0) FROM fleet_payments WHERE rider_id = ?) AS balance`,
    [riderId, riderId]
  );
  return Number(row.balance);
}

// Creates missing 2-day charges for riders whose status is active. Suspended or inactive riders
// stop accruing new charges, but existing arrears remain. Safe to run repeatedly: (rider_id, period_start)
// is unique, so a period is never charged twice. Returns the number of charges created.
async function generateObligations({ riderId } = {}) {
  const [riders] = await pool.query(
    `SELECT DISTINCT r.id
     FROM fleet_riders r JOIN fleet_assignments a ON a.rider_id = r.id
     WHERE r.status = 'active' ${riderId ? 'AND r.id = ?' : ''}`,
    riderId ? [riderId] : []
  );
  const today = todayKigali();
  let created = 0;
  for (const { id } of riders) {
    created += await withTransaction(async (conn) => {
      if (!(await lockRider(conn, id))) return 0;
      const [assignments] = await conn.query(
        'SELECT id, start_date, end_date, daily_rate FROM fleet_assignments WHERE rider_id = ?',
        [id]
      );
      let n = 0;
      for (const a of assignments) {
        for (const period of chargeablePeriods(a.start_date, a.end_date, today)) {
          // Due on the first day of the period.
          const [res] = await conn.query(
            `INSERT IGNORE INTO fleet_obligations (id, assignment_id, rider_id, period_start, due_date, amount)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [genId(), a.id, id, period, period, periodCharge(period, a.daily_rate, a.end_date)]
          );
          n += res.affectedRows;
        }
      }
      if (n > 0) await allocateCredit(conn, id);
      return n;
    });
  }
  return created;
}

module.exports = { generateObligations, openObligations, allocateCredit, riderBalance, lockRider };
