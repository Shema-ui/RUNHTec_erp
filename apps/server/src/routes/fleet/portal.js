// Rider portal. Public routes, but each one needs the rider's private link token.
// The token is 256 random bits and only its hash is stored, so the link cannot be guessed or read from the database.
// Mounted before the staff sign-in gate on purpose (see fleet/index.js).
const express = require('express');
const pool = require('../../db');
const { wrap, ValidationError } = require('../../fleet/http');
const { fleetErrorHandler } = require('../../fleet/http');
const v = require('../../fleet/validate');
const { withTransaction, auditFleet } = require('../../fleet/db');
const { riderBalance } = require('../../fleet/obligations');
const { contractHash, hashToken } = require('../../fleet/contracts');

const router = express.Router();
const { riderPortalEnabled } = require('../../fleet/portalAccess');

// Rider access is switched off for now. Every portal route answers "not available" until it is turned on.
router.use('/api/rider-portal', (req, res, next) => {
  if (riderPortalEnabled()) return next();
  return res.status(404).json({ message: 'Rider access is not available yet.' });
});
const normName = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

async function riderFromToken(conn, token) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ''))) return null;
  const [[rider]] = await conn.query(
    'SELECT id, full_name, phone, status FROM fleet_riders WHERE portal_token_hash = ?',
    [hashToken(token)]
  );
  return rider || null;
}

const invalidLink = () => new ValidationError('This link is not valid. Ask the office for a new one.', 404);

function stageOf(c) {
  if (c.notarized_on) return 'notarized';
  if (c.countersigned_at) return 'awaiting notary';
  if (c.rider_signed_at) return 'awaiting countersignature';
  return 'awaiting your signature';
}

router.get(
  '/api/rider-portal/:token',
  wrap(async (req, res) => {
    const rider = await riderFromToken(pool, req.params.token);
    if (!rider) throw invalidLink();

    const [[assignment]] = await pool.query(
      `SELECT a.start_date, a.daily_rate, m.registration_no, m.make, m.model
       FROM fleet_assignments a JOIN fleet_motorcycles m ON m.id = a.motorcycle_id
       WHERE a.rider_id = ? AND a.end_date IS NULL`,
      [rider.id]
    );
    const [contracts] = await pool.query(
      'SELECT id, body, content_hash, created, rider_signed_at, countersigned_at, notarized_on, notary_name FROM fleet_contracts WHERE rider_id = ? ORDER BY created DESC',
      [rider.id]
    );
    const [payments] = await pool.query(
      'SELECT amount, paid_on, method, reference FROM fleet_payments WHERE rider_id = ? ORDER BY paid_on DESC, id DESC LIMIT 50',
      [rider.id]
    );
    const [charges] = await pool.query(
      `SELECT o.period_start, o.due_date, o.amount, COALESCE(SUM(pa.amount), 0) AS paid
       FROM fleet_obligations o LEFT JOIN fleet_payment_allocations pa ON pa.obligation_id = o.id
       WHERE o.rider_id = ? GROUP BY o.id, o.period_start, o.due_date, o.amount
       ORDER BY o.period_start DESC LIMIT 30`,
      [rider.id]
    );

    res.json({
      rider: { full_name: rider.full_name, phone: rider.phone, status: rider.status },
      motorcycle: assignment || null,
      balance: await riderBalance(pool, rider.id),
      charges: charges.map((c) => ({ ...c, paid: Number(c.paid), amount: Number(c.amount) })),
      payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
      contracts: contracts.map((c) => ({
        id: c.id,
        body: c.body,
        stage: stageOf(c),
        created: c.created,
        rider_signed_at: c.rider_signed_at,
        countersigned_at: c.countersigned_at,
        notarized_on: c.notarized_on,
        notary_name: c.notary_name,
        integrity: contractHash(c.body) === c.content_hash ? 'intact' : 'CHANGED - contact the office',
        can_sign: !c.rider_signed_at,
      })),
    });
  })
);

// The rider signs by typing their full name exactly as registered. The time and IP address are recorded.
router.post(
  '/api/rider-portal/:token/contracts/:contractId/sign',
  wrap(async (req, res) => {
    const contractId = v.id(req.params.contractId, 'Contract');
    const body = req.body || {};
    if (body.agree !== true) throw new ValidationError('Tick the box to confirm you have read and agree to the contract.');
    await withTransaction(async (conn) => {
      const rider = await riderFromToken(conn, req.params.token);
      if (!rider) throw invalidLink();
      const [[c]] = await conn.query('SELECT * FROM fleet_contracts WHERE id = ? AND rider_id = ? FOR UPDATE', [contractId, rider.id]);
      if (!c) throw new ValidationError('Contract not found.', 404);
      if (c.rider_signed_at) throw new ValidationError('You have already signed this contract.', 409);
      if (contractHash(c.body) !== c.content_hash) throw new ValidationError('This contract no longer matches its record. Contact the office.', 409);
      if (normName(body.name) !== normName(rider.full_name)) {
        throw new ValidationError(`Type your full name exactly as it is registered: ${rider.full_name}.`);
      }
      await conn.query(
        `UPDATE fleet_contracts SET rider_signed_name = ?, rider_signed_at = NOW(), rider_signed_ip = ?, rider_user_agent = ?
         WHERE id = ?`,
        [rider.full_name, String(req.ip || '').slice(0, 64), String(req.get('user-agent') || '').slice(0, 255), contractId]
      );
      await auditFleet(conn, null, 'rider signed contract', 'fleet contract', contractId, { rider: rider.full_name });
    });
    res.json({ id: contractId });
  })
);

router.use('/api/rider-portal', fleetErrorHandler);

module.exports = router;
