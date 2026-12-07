// Fleet service and maintenance records.
const express = require('express');
const pool = require('../../db');
const { genId } = require('../../idGen');
const { wrap, ValidationError } = require('../../fleet/http');
const v = require('../../fleet/validate');
const { withTransaction, auditFleet } = require('../../fleet/db');
const { todayKigali, addDays } = require('../../fleet/rules');

const router = express.Router();

router.get(
  '/api/fleet/maintenance',
  wrap(async (req, res) => {
    const params = [];
    let where = '1=1';
    const motoId = v.str(req.query.motorcycle_id);
    if (motoId) {
      where += ' AND mt.motorcycle_id = ?';
      params.push(v.id(motoId, 'Motorcycle'));
    }
    const [rows] = await pool.query(
      `SELECT mt.id, mt.motorcycle_id, m.registration_no, mt.service_type, mt.service_date,
              mt.odometer_km, mt.cost, mt.next_service_date, mt.notes
       FROM fleet_maintenance mt JOIN fleet_motorcycles m ON m.id = mt.motorcycle_id
       WHERE ${where} ORDER BY mt.service_date DESC, mt.id DESC LIMIT 500`,
      params
    );
    res.json({ records: rows.map((r) => ({ ...r, cost: Number(r.cost) })) });
  })
);

// Services due within the next two weeks, using each motorcycle's most recent record.
router.get(
  '/api/fleet/maintenance/due',
  wrap(async (req, res) => {
    const limit = addDays(todayKigali(), 14);
    const [rows] = await pool.query(
      `SELECT mt.id, mt.motorcycle_id, m.registration_no, mt.service_type, mt.next_service_date
       FROM fleet_maintenance mt
       JOIN fleet_motorcycles m ON m.id = mt.motorcycle_id
       WHERE mt.next_service_date <= ?
         AND mt.id = (SELECT x.id FROM fleet_maintenance x WHERE x.motorcycle_id = mt.motorcycle_id
                      ORDER BY x.service_date DESC, x.created DESC LIMIT 1)
       ORDER BY mt.next_service_date`,
      [limit]
    );
    res.json({ due: rows });
  })
);

router.post(
  '/api/fleet/maintenance',
  wrap(async (req, res) => {
    const body = req.body || {};
    const motorcycleId = v.id(body.motorcycle_id, 'Motorcycle');
    const data = {
      motorcycle_id: motorcycleId,
      service_type: v.requiredText(body.service_type, 'Service type', 80),
      service_date: v.requiredDate(body.service_date, 'Service date'),
      odometer_km: v.optionalWhole(body.odometer_km, 'Odometer', 0, 10000000),
      cost: v.whole(v.str(body.cost) || '0', 'Cost', 0, 10000000),
      next_service_date: v.optionalDate(body.next_service_date, 'Next service date'),
      notes: v.optionalText(body.notes, 'Notes', 255),
    };
    if (data.next_service_date && data.next_service_date < data.service_date) {
      throw new ValidationError('The next service date cannot be before the service date.');
    }
    const id = genId();
    await withTransaction(async (conn) => {
      const [[moto]] = await conn.query('SELECT id, registration_no FROM fleet_motorcycles WHERE id = ?', [motorcycleId]);
      if (!moto) throw new ValidationError('Motorcycle not found.', 404);
      await conn.query('INSERT INTO fleet_maintenance SET ?', [{ ...data, id, recorded_by: req.user.id }]);
      await auditFleet(conn, req.user, 'recorded service for', 'fleet motorcycle', motorcycleId, {
        registration_no: moto.registration_no, service_type: data.service_type, cost: data.cost,
      });
    });
    res.status(201).json({ id });
  })
);

module.exports = router;
