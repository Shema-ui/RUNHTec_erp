// Staff view of hire contracts: list, read, countersign and record notarization.
// Contracts are never edited or deleted here. A signed contract's text is checked against its stored hash.
const express = require('express');
const pool = require('../../db');
const { wrap, ValidationError } = require('../../fleet/http');
const v = require('../../fleet/validate');
const { withTransaction, auditFleet } = require('../../fleet/db');
const { contractHash } = require('../../fleet/contracts');

const router = express.Router();

// Where a contract is in the signing steps.
function stageOf(c) {
  if (c.notarized_on) return 'notarized';
  if (c.countersigned_at) return 'awaiting notary';
  if (c.rider_signed_at) return 'awaiting countersignature';
  return 'awaiting rider signature';
}

router.get(
  '/api/fleet/contracts',
  wrap(async (req, res) => {
    const params = [];
    let where = '1=1';
    const riderId = v.str(req.query.rider_id);
    if (riderId) {
      where += ' AND c.rider_id = ?';
      params.push(v.id(riderId, 'Rider'));
    }
    const [rows] = await pool.query(
      `SELECT c.id, c.rider_id, r.full_name AS rider_name, m.registration_no, c.created,
              c.rider_signed_at, c.countersigned_at, c.notarized_on
       FROM fleet_contracts c
       JOIN fleet_riders r ON r.id = c.rider_id
       JOIN fleet_motorcycles m ON m.id = c.motorcycle_id
       WHERE ${where} ORDER BY c.created DESC LIMIT 500`,
      params
    );
    res.json({ contracts: rows.map((c) => ({ ...c, stage: stageOf(c) })) });
  })
);

router.get(
  '/api/fleet/contracts/:id',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Contract');
    const [[c]] = await pool.query(
      `SELECT c.*, r.full_name AS rider_name, m.registration_no
       FROM fleet_contracts c
       JOIN fleet_riders r ON r.id = c.rider_id
       JOIN fleet_motorcycles m ON m.id = c.motorcycle_id
       WHERE c.id = ?`,
      [id]
    );
    if (!c) throw new ValidationError('Contract not found.', 404);
    res.json({
      contract: { ...c, stage: stageOf(c), content_hash: undefined },
      integrity: contractHash(c.body) === c.content_hash ? 'intact' : 'CHANGED - do not rely on this copy',
    });
  })
);

router.post(
  '/api/fleet/contracts/:id/countersign',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Contract');
    await withTransaction(async (conn) => {
      const [[c]] = await conn.query('SELECT * FROM fleet_contracts WHERE id = ? FOR UPDATE', [id]);
      if (!c) throw new ValidationError('Contract not found.', 404);
      if (!c.rider_signed_at) throw new ValidationError('The rider has not signed this contract yet.', 409);
      if (c.countersigned_at) throw new ValidationError('This contract is already countersigned.', 409);
      const name = req.user.name || req.user.email;
      await conn.query(
        'UPDATE fleet_contracts SET countersigned_by = ?, countersigned_name = ?, countersigned_at = NOW() WHERE id = ?',
        [req.user.id, name, id]
      );
      await auditFleet(conn, req.user, 'countersigned contract', 'fleet contract', id, null);
    });
    res.json({ id });
  })
);

// Records the notary's details. The stamp image is optional. It is a file already uploaded to the ERP files store.
router.post(
  '/api/fleet/contracts/:id/notary',
  wrap(async (req, res) => {
    const id = v.id(req.params.id, 'Contract');
    const body = req.body || {};
    const data = {
      notary_name: v.requiredText(body.notary_name, 'Notary name', 120),
      notary_reg_no: v.requiredText(body.notary_reg_no, 'Notary registration number', 60),
      notarized_on: v.requiredDate(body.notarized_on, 'Notarized date'),
      notary_stamp_file_id: v.str(body.notary_stamp_file_id) ? v.id(body.notary_stamp_file_id, 'Stamp file') : null,
    };
    await withTransaction(async (conn) => {
      const [[c]] = await conn.query('SELECT id, countersigned_at, notarized_on FROM fleet_contracts WHERE id = ? FOR UPDATE', [id]);
      if (!c) throw new ValidationError('Contract not found.', 404);
      if (!c.countersigned_at) throw new ValidationError('Countersign the contract before recording notarization.', 409);
      if (c.notarized_on) throw new ValidationError('This contract is already notarized.', 409);
      if (data.notary_stamp_file_id) {
        const [[f]] = await conn.query('SELECT id FROM files WHERE id = ?', [data.notary_stamp_file_id]);
        if (!f) throw new ValidationError('The stamp file could not be found. Upload it again.', 400);
      }
      await conn.query('UPDATE fleet_contracts SET ? WHERE id = ?', [data, id]);
      await auditFleet(conn, req.user, 'recorded notarization of', 'fleet contract', id, { notary: data.notary_name });
    });
    res.json({ id });
  })
);

module.exports = router;
