// Fleet overview: counts, money owed and things that need attention soon.
const express = require('express');
const pool = require('../../db');
const { wrap } = require('../../fleet/http');
const { todayKigali, addDays, mondayOf } = require('../../fleet/rules');

const router = express.Router();

router.get(
  '/api/fleet/dashboard',
  wrap(async (req, res) => {
    const today = todayKigali();
    const in30 = addDays(today, 30);
    const thisWeek = mondayOf(today);

    const [motoRows] = await pool.query('SELECT status, COUNT(*) AS n FROM fleet_motorcycles GROUP BY status');
    const motorcycles = Object.fromEntries(motoRows.map((r) => [r.status, Number(r.n)]));

    const [[riders]] = await pool.query("SELECT COUNT(*) AS n FROM fleet_riders WHERE status = 'active'");
    const [[owed]] = await pool.query(
      `SELECT (SELECT COALESCE(SUM(amount), 0) FROM fleet_obligations)
            - (SELECT COALESCE(SUM(amount), 0) FROM fleet_payments) AS net_owed`
    );
    // Riders with at least one charge past its due date that is not fully paid.
    const [[overdue]] = await pool.query(
      `SELECT COUNT(DISTINCT rider_id) AS n FROM (
         SELECT o.id, o.rider_id, o.amount - COALESCE(SUM(a.amount), 0) AS owed
         FROM fleet_obligations o LEFT JOIN fleet_payment_allocations a ON a.obligation_id = o.id
         WHERE o.due_date < ?
         GROUP BY o.id, o.rider_id, o.amount
         HAVING owed > 0) x`,
      [today]
    );
    const [[weekCharges]] = await pool.query(
      'SELECT COALESCE(SUM(amount), 0) AS total, COUNT(*) AS n FROM fleet_obligations WHERE week_start = ?',
      [thisWeek]
    );
    const [[docs]] = await pool.query(
      `SELECT
         (SELECT COUNT(*) FROM fleet_motorcycles WHERE insurance_expiry BETWEEN ? AND ?) AS insurance,
         (SELECT COUNT(*) FROM fleet_motorcycles WHERE inspection_expiry BETWEEN ? AND ?) AS inspection,
         (SELECT COUNT(*) FROM fleet_riders WHERE licence_expiry BETWEEN ? AND ?) AS licences`,
      [today, in30, today, in30, today, in30]
    );
    const [[service]] = await pool.query(
      `SELECT COUNT(*) AS n FROM fleet_maintenance mt
       WHERE mt.next_service_date <= ?
         AND mt.id = (SELECT x.id FROM fleet_maintenance x WHERE x.motorcycle_id = mt.motorcycle_id
                      ORDER BY x.service_date DESC, x.created DESC LIMIT 1)`,
      [addDays(today, 14)]
    );

    res.json({
      today,
      motorcycles,
      active_riders: Number(riders.n),
      net_owed: Number(owed.net_owed),
      overdue_riders: Number(overdue.n),
      this_week: { due: Number(weekCharges.total), riders_charged: Number(weekCharges.n), week_start: thisWeek },
      expiring_within_30_days: {
        insurance: Number(docs.insurance),
        inspection: Number(docs.inspection),
        licences: Number(docs.licences),
      },
      services_due_within_14_days: Number(service.n),
    });
  })
);

module.exports = router;
