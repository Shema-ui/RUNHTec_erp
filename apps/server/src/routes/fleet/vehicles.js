// Fleet motorcycles, riders and assignments.
const express = require('express');
const pool = require('../../db');
const { genId } = require('../../idGen');
const { wrap, ValidationError } = require('../../fleet/http');
const v = require('../../fleet/validate');
const { withTransaction, auditFleet } = require('../../fleet/db');
const { generateObligations, riderBalance, openObligations } = require('../../fleet/obligations');
const { todayKigali, DAILY_RATE, billingPeriods } = require('../../fleet/rules');
const { buildContractBody, contractHash, newPortalToken, hashToken } = require('../../fleet/contracts');
const { riderPortalEnabled } = require('../../fleet/portalAccess');

// Standard charge: RWF 6,000 a day, not charged on Sundays (so RWF 12,000 per 2 days, less on a period with a Sunday).
const DEFAULT_DAILY_RATE = DAILY_RATE;

const router = express.Router();
const MOTO_SETTABLE = ['available', 'maintenance', 'inactive'];
const RIDER_STATUS = ['active', 'suspended', 'inactive'];
const PHONE = /^\+?[0-9 ()-]{7,30}$/;
const maskId = (id) => (id ? `•••• ${String(id).slice(-4)}` : null);
// Full national IDs are for the Super Admin only.
const canSeeFullId = (user) => user?.role === 'super_admin';

function cleanMotorcycle(src) {
  return {
    registration_no: v.requiredText(src.registration_no, 'Registration number', 20).toUpperCase(),
    make: v.requiredText(src.make, 'Make', 60),
    model: v.requiredText(src.model, 'Model', 60),
    year: v.optionalWhole(src.year, 'Year', 1980, 2100),
    colour: v.optionalText(src.colour, 'Colour', 40),
    chassis_no: v.optionalText(src.chassis_no, 'Chassis number', 60),
    engine_no: v.optionalText(src.engine_no, 'Engine number', 60),
    purchase_price: v.optionalWhole(src.purchase_price, 'Purchase price', 0, 10000000000),
    purchase_date: v.optionalDate(src.purchase_date, 'Purchase date'),
    insurance_expiry: v.optionalDate(src.insurance_expiry, 'Insurance expiry'),
    inspection_expiry: v.optionalDate(src.inspection_expiry, 'Inspection expiry'),
    notes: v.optionalText(src.notes, 'Notes', 2000),
  };
}

function cleanRider(src) {
  const phone = v.requiredText(src.phone, 'Phone number', 30);
  if (!PHONE.test(phone)) throw new ValidationError('The phone number looks invalid. Use digits, optionally starting with +.');
  return {
    full_name: v.requiredText(src.full_name, 'Full name', 120),
    phone,
    national_id: v.optionalText(src.national_id, 'National ID', 40),
    address: v.optionalText(src.address, 'Address', 255),
    licence_no: v.optionalText(src.licence_no, 'Licence number', 40),
    licence_expiry: v.optionalDate(src.licence_expiry, 'Licence expiry'),
    emergency_name: v.optionalText(src.emergency_name, 'Emergency contact name', 120),
    emergency_phone: v.optionalText(src.emergency_phone, 'Emergency contact phone', 30),
    notes: v.optionalText(src.notes, 'Notes', 2000),
  };
}

// ---------- Motorcycles ----------

router.get(
  '/api/fleet/motorcycles',
  wrap(async (req, res) => {
    const q = `%${v.str(req.query.q)}%`;
    const params = [q, q, q, q];
    let statusSql = '';
    const status = v.str(req.query.status);
    if (status) {
      v.oneOf(status, ['available', 'assigned', 'maintenance', 'inactive'], 'Status');
      statusSql = 'AND m.status = ?';
      params.push(status);
    }
    const [rows] = await pool.query(
      `SELECT m.id, m.registration_no, m.make, m.model, m.year, m.colour, m.status,
              m.insurance_expiry, m.inspection_expiry, r.id AS rider_id, r.full_name AS rider_name
       FROM fleet_motorcycles m
       LEFT JOIN fleet_assignments a ON a.motorcycle_id = m.id AND a.end_date IS NULL
       LEFT JOIN fleet_riders r ON r.id = a.rider_id
       WHERE (m.registration_no LIKE ? OR m.make LIKE ? OR m.model LIKE ? OR COALESCE(r.full_name, '') LIKE ?)
       ${statusSql}
       ORDER BY m.registration_no
       LIMIT 500`,
      params
    );
    res.json({ motorcycles: rows });
  })
);

router.get(
  '/api/fleet/motorcycles/:id',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Motorcycle');
    const [[moto]] = await pool.query('SELECT * FROM fleet_motorcycles WHERE id = ?', [id]);
    if (!moto) throw new ValidationError('Motorcycle not found.', 404);
    const [assignments] = await pool.query(
      `SELECT a.id, a.start_date, a.end_date, a.daily_rate, r.id AS rider_id, r.full_name
       FROM fleet_assignments a JOIN fleet_riders r ON r.id = a.rider_id
       WHERE a.motorcycle_id = ? ORDER BY a.start_date DESC, a.id DESC`,
      [id]
    );
    res.json({ motorcycle: moto, assignments });
  })
);

router.post(
  '/api/fleet/motorcycles',
  wrap(async (req, res) => {
    const body = req.body || {};
    const data = cleanMotorcycle(body);
    const status = v.oneOf(v.str(body.status) || 'available', MOTO_SETTABLE, 'Status');
    const id = genId();
    await withTransaction(async (conn) => {
      await conn.query('INSERT INTO fleet_motorcycles SET ?', [{ ...data, id, status }]);
      await auditFleet(conn, req.user, 'created', 'fleet motorcycle', id, { registration_no: data.registration_no });
    });
    res.status(201).json({ id });
  })
);

// Partial update: fields not sent keep their current values.
router.put(
  '/api/fleet/motorcycles/:id',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Motorcycle');
    const body = req.body || {};
    await withTransaction(async (conn) => {
      const [[existing]] = await conn.query('SELECT * FROM fleet_motorcycles WHERE id = ? FOR UPDATE', [id]);
      if (!existing) throw new ValidationError('Motorcycle not found.', 404);
      const data = cleanMotorcycle({ ...existing, ...body });
      const [open] = await conn.query('SELECT id FROM fleet_assignments WHERE motorcycle_id = ? AND end_date IS NULL', [id]);
      let status;
      if (open.length) {
        if (v.str(body.status) && v.str(body.status) !== 'assigned') {
          throw new ValidationError('This motorcycle is assigned to a rider. Unassign it before changing its status.', 409);
        }
        status = 'assigned';
      } else {
        const requested = v.str(body.status) || (existing.status === 'assigned' ? 'available' : existing.status);
        status = v.oneOf(requested, MOTO_SETTABLE, 'Status');
      }
      await conn.query('UPDATE fleet_motorcycles SET ?, status = ? WHERE id = ?', [data, status, id]);
      await auditFleet(conn, req.user, 'updated', 'fleet motorcycle', id, { status: [existing.status, status] });
    });
    res.json({ id });
  })
);

// Assigns a motorcycle to an active rider. Both rows are locked, so two requests cannot take the same bike or rider.
router.post(
  '/api/fleet/motorcycles/:id/assign',
  wrap(async (req, res) => {
    const motoId = v.id(req.params.id, 'Motorcycle');
    const body = req.body || {};
    const riderId = v.id(body.rider_id, 'Rider');
    const startDate = v.optionalDate(body.start_date, 'Start date') || todayKigali();
    const dailyRate = v.whole(body.daily_rate || DEFAULT_DAILY_RATE, 'Daily rate', 1, 10000000);

    const assignmentId = genId();
    await withTransaction(async (conn) => {
      const [[moto]] = await conn.query('SELECT * FROM fleet_motorcycles WHERE id = ? FOR UPDATE', [motoId]);
      if (!moto) throw new ValidationError('Motorcycle not found.', 404);
      if (moto.status === 'maintenance' || moto.status === 'inactive') {
        throw new ValidationError(`This motorcycle is ${moto.status === 'maintenance' ? 'under maintenance' : 'inactive'}. Set it to Available first.`, 409);
      }
      const [motoOpen] = await conn.query('SELECT id FROM fleet_assignments WHERE motorcycle_id = ? AND end_date IS NULL', [motoId]);
      if (motoOpen.length) throw new ValidationError('This motorcycle is already assigned. Unassign it first.', 409);

      const [[rider]] = await conn.query('SELECT * FROM fleet_riders WHERE id = ? FOR UPDATE', [riderId]);
      if (!rider) throw new ValidationError('Rider not found.', 404);
      if (rider.status !== 'active') throw new ValidationError(`${rider.full_name} is ${rider.status}. Only active riders can be assigned.`, 409);
      const [riderOpen] = await conn.query('SELECT id FROM fleet_assignments WHERE rider_id = ? AND end_date IS NULL', [riderId]);
      if (riderOpen.length) throw new ValidationError(`${rider.full_name} already has a motorcycle. Unassign it first.`, 409);

      await conn.query(
        'INSERT INTO fleet_assignments (id, motorcycle_id, rider_id, start_date, daily_rate) VALUES (?, ?, ?, ?, ?)',
        [assignmentId, motoId, riderId, startDate, dailyRate]
      );
      await conn.query("UPDATE fleet_motorcycles SET status = 'assigned' WHERE id = ?", [motoId]);
      // The hire contract is created now, and the rider signs it through their portal link.
      const contractBody = buildContractBody({ rider, motorcycle: moto, startDate, dailyRate });
      await conn.query(
        'INSERT INTO fleet_contracts (id, assignment_id, rider_id, motorcycle_id, body, content_hash) VALUES (?, ?, ?, ?, ?, ?)',
        [genId(), assignmentId, riderId, motoId, contractBody, contractHash(contractBody)]
      );
      await auditFleet(conn, req.user, 'assigned', 'fleet motorcycle', motoId, {
        registration_no: moto.registration_no, rider: rider.full_name, start_date: startDate, daily_rate: dailyRate,
      });
    });
    await generateObligations({ riderId });
    res.status(201).json({ id: assignmentId });
  })
);

// Ends the open assignment. History is kept. Unpaid charges after the end date are removed; paid ones are kept.
router.post(
  '/api/fleet/motorcycles/:id/unassign',
  wrap(async (req, res) => {
    const motoId = v.id(req.params.id, 'Motorcycle');
    const endInput = v.optionalDate((req.body || {}).end_date, 'End date');
    const riderId = await withTransaction(async (conn) => {
      const [[moto]] = await conn.query('SELECT id, registration_no FROM fleet_motorcycles WHERE id = ? FOR UPDATE', [motoId]);
      if (!moto) throw new ValidationError('Motorcycle not found.', 404);
      const [[current]] = await conn.query('SELECT * FROM fleet_assignments WHERE motorcycle_id = ? AND end_date IS NULL FOR UPDATE', [motoId]);
      if (!current) throw new ValidationError('This motorcycle is not assigned to anyone.', 409);
      const endDate = endInput || todayKigali();
      if (endDate < current.start_date) throw new ValidationError('The end date cannot be before the start date.');

      await conn.query('UPDATE fleet_assignments SET end_date = ? WHERE id = ?', [endDate, current.id]);
      await conn.query("UPDATE fleet_motorcycles SET status = 'available' WHERE id = ?", [motoId]);
      const [del] = await conn.query(
        `DELETE o FROM fleet_obligations o
         LEFT JOIN fleet_payment_allocations pa ON pa.obligation_id = o.id
         WHERE o.assignment_id = ? AND o.period_start > ? AND pa.id IS NULL`,
        [current.id, endDate]
      );
      // A pair cut short by the end date keeps only the days worked. Paid charges are not changed.
      for (const p of billingPeriods(current.start_date, endDate, endDate, current.daily_rate)) {
        await conn.query(
          `UPDATE fleet_obligations o SET o.amount = ?
           WHERE o.assignment_id = ? AND o.period_start = ?
             AND NOT EXISTS (SELECT 1 FROM fleet_payment_allocations pa WHERE pa.obligation_id = o.id)`,
          [p.amount, current.id, p.period_start]
        );
      }
      await auditFleet(conn, req.user, 'unassigned', 'fleet motorcycle', motoId, {
        registration_no: moto.registration_no, end_date: endDate, unpaid_charges_removed: del.affectedRows,
      });
      return current.rider_id;
    });
    await generateObligations({ riderId });
    res.json({ ok: true });
  })
);

// ---------- Riders ----------

router.get(
  '/api/fleet/riders',
  wrap(async (req, res) => {
    const q = `%${v.str(req.query.q)}%`;
    const params = [q, q, q];
    let statusSql = '';
    const status = v.str(req.query.status);
    if (status) {
      v.oneOf(status, RIDER_STATUS, 'Status');
      statusSql = 'AND r.status = ?';
      params.push(status);
    }
    const [rows] = await pool.query(
      `SELECT r.id, r.full_name, r.phone, r.national_id, r.status, r.licence_expiry, m.registration_no,
              (SELECT COALESCE(SUM(amount), 0) FROM fleet_obligations WHERE rider_id = r.id)
            - (SELECT COALESCE(SUM(amount), 0) FROM fleet_payments WHERE rider_id = r.id) AS balance
       FROM fleet_riders r
       LEFT JOIN fleet_assignments a ON a.rider_id = r.id AND a.end_date IS NULL
       LEFT JOIN fleet_motorcycles m ON m.id = a.motorcycle_id
       WHERE (r.full_name LIKE ? OR r.phone LIKE ? OR COALESCE(m.registration_no, '') LIKE ?)
       ${statusSql}
       ORDER BY r.full_name
       LIMIT 500`,
      params
    );
    res.json({ riders: rows.map((r) => ({ ...r, national_id: maskId(r.national_id), balance: Number(r.balance) })) });
  })
);

router.get(
  '/api/fleet/riders/:id',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Rider');
    const [[rider]] = await pool.query('SELECT * FROM fleet_riders WHERE id = ?', [id]);
    if (!rider) throw new ValidationError('Rider not found.', 404);

    let nationalId = maskId(rider.national_id);
    if (req.query.reveal === '1' && rider.national_id && canSeeFullId(req.user)) {
      await auditFleet(null, req.user, 'revealed national ID of', 'fleet rider', id, null);
      nationalId = rider.national_id;
    }
    const [assignments] = await pool.query(
      `SELECT a.id, a.start_date, a.end_date, a.daily_rate, m.id AS motorcycle_id, m.registration_no
       FROM fleet_assignments a JOIN fleet_motorcycles m ON m.id = a.motorcycle_id
       WHERE a.rider_id = ? ORDER BY a.start_date DESC, a.id DESC`,
      [id]
    );
    const [obligations] = await pool.query(
      `SELECT o.id, o.period_start, o.due_date, o.amount, COALESCE(SUM(pa.amount), 0) AS paid
       FROM fleet_obligations o LEFT JOIN fleet_payment_allocations pa ON pa.obligation_id = o.id
       WHERE o.rider_id = ? GROUP BY o.id, o.period_start, o.due_date, o.amount
       ORDER BY o.period_start DESC LIMIT 300`,
      [id]
    );
    const [payments] = await pool.query(
      'SELECT id, amount, paid_on, method, reference, notes FROM fleet_payments WHERE rider_id = ? ORDER BY paid_on DESC, id DESC LIMIT 200',
      [id]
    );
    res.json({
      rider: { ...rider, national_id: nationalId, portal_token_hash: undefined },
      balance: await riderBalance(pool, id),
      open_obligations: await openObligations(pool, id),
      assignments,
      obligations: obligations.map((o) => ({ ...o, paid: Number(o.paid) })),
      payments,
    });
  })
);

router.post(
  '/api/fleet/riders',
  wrap(async (req, res) => {
    const data = cleanRider(req.body || {});
    const id = genId();
    await withTransaction(async (conn) => {
      await conn.query('INSERT INTO fleet_riders SET ?', [{ ...data, id, status: 'active' }]);
      await auditFleet(conn, req.user, 'created', 'fleet rider', id, { full_name: data.full_name });
    });
    res.status(201).json({ id });
  })
);

router.put(
  '/api/fleet/riders/:id',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Rider');
    const body = req.body || {};
    await withTransaction(async (conn) => {
      const [[existing]] = await conn.query('SELECT * FROM fleet_riders WHERE id = ? FOR UPDATE', [id]);
      if (!existing) throw new ValidationError('Rider not found.', 404);
      // A masked ID sent back from the form (or nothing) must not overwrite the stored number.
      const incomingId = body.national_id;
      const keepId = incomingId === undefined || String(incomingId).startsWith('•');
      const data = cleanRider({ ...existing, ...body, national_id: keepId ? existing.national_id : incomingId });
      await conn.query('UPDATE fleet_riders SET ? WHERE id = ?', [data, id]);
      await auditFleet(conn, req.user, 'updated', 'fleet rider', id, null);
    });
    res.json({ id });
  })
);

// Suspending or deactivating is blocked while a motorcycle is assigned. History is never deleted.
router.post(
  '/api/fleet/riders/:id/status',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Rider');
    const status = v.oneOf(v.str((req.body || {}).status), RIDER_STATUS, 'Status');
    await withTransaction(async (conn) => {
      const [[rider]] = await conn.query('SELECT id, full_name, status FROM fleet_riders WHERE id = ? FOR UPDATE', [id]);
      if (!rider) throw new ValidationError('Rider not found.', 404);
      if (status !== 'active') {
        const [open] = await conn.query('SELECT id FROM fleet_assignments WHERE rider_id = ? AND end_date IS NULL', [id]);
        if (open.length) throw new ValidationError("Unassign this rider's motorcycle first.", 409);
      }
      await conn.query('UPDATE fleet_riders SET status = ? WHERE id = ?', [status, id]);
      await auditFleet(conn, req.user, 'changed status of', 'fleet rider', id, { from: rider.status, to: status });
    });
    res.json({ id });
  })
);

// Creates or replaces a rider's private portal link. The link is shown once. The old link stops working.
router.post(
  '/api/fleet/riders/:id/portal-link',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Rider');
    if (!riderPortalEnabled()) throw new ValidationError('Rider access is switched off for now. It will be turned on later.', 403);
    const token = newPortalToken();
    await withTransaction(async (conn) => {
      const [[rider]] = await conn.query('SELECT id, full_name FROM fleet_riders WHERE id = ? FOR UPDATE', [id]);
      if (!rider) throw new ValidationError('Rider not found.', 404);
      await conn.query('UPDATE fleet_riders SET portal_token_hash = ? WHERE id = ?', [hashToken(token), id]);
      await auditFleet(conn, req.user, 'created a portal link for', 'fleet rider', id, { full_name: rider.full_name });
    });
    res.json({ path: `/rider/${token}` });
  })
);

module.exports = router;
