// Approvals for project costs, invoices and payments (rules in approvals.js).
const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../auth');
const approvals = require('../approvals');

const router = express.Router();
const FINANCE = ['super_admin', 'accountant'];
// A project's own team can see the approval state of the costs they logged.
const COST_SEE = ['super_admin', 'accountant', 'project_manager', 'lead_technician'];

// What is waiting for me.
router.get('/queue', requireAuth, async (req, res) => {
  if (!FINANCE.includes(req.user.role)) return res.status(403).json({ message: 'Not allowed.' });
  try {
    res.json({ items: await approvals.queueFor(req.user), chain: approvals.CHAIN });
  } catch (err) { res.status(400).json({ message: err.message }); }
});

// The approval state and history of one record.
router.get('/:entity/:id', requireAuth, async (req, res) => {
  const { entity, id } = req.params;
  if (!approvals.isEntity(entity)) return res.status(404).json({ message: 'Unknown record type.' });
  const allowed = entity === 'project_costs' ? COST_SEE : FINANCE;
  if (!allowed.includes(req.user.role)) return res.status(403).json({ message: 'Not allowed.' });
  try {
    const [events] = await pool.query('SELECT event, step, actor_name, actor_role, note, created FROM approval_events WHERE entity = ? AND entity_id = ? ORDER BY created, id', [entity, id]);
    res.json({ status: await approvals.status(entity, id), events });
  } catch (err) { res.status(400).json({ message: err.message }); }
});

// Approve this step, or return the record with a note.
// POST /api/approvals/:entity/:id/decide {decision: 'approve'|'reject', note}
router.post('/:entity/:id/decide', requireAuth, async (req, res) => {
  const { entity, id } = req.params;
  const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
  const note = String(req.body?.note || '').trim().slice(0, 500);
  if (decision === 'reject' && note.length < 3) return res.status(400).json({ message: 'Say why you are returning it.' });
  if (!FINANCE.includes(req.user.role)) return res.status(403).json({ message: 'Only finance can approve.' });
  try {
    const out = await approvals.decide(entity, id, req.user, decision, note);
    if (!out.ok) return res.status(out.code || 400).json({ message: out.error });
    res.json(out);
  } catch (err) { res.status(400).json({ message: err.message }); }
});

module.exports = router;
