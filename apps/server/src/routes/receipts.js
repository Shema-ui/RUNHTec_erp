// Project payment receipt: status for the staff screen, and manual resend.
const express = require('express');
const { requireAuth } = require('../auth');
const { getReceipt, sendProjectReceipt } = require('../receipts');

const router = express.Router();
const STAFF = ['super_admin', 'admin', 'sales', 'project_manager', 'accountant'];
const REASONS = {
  not_paid: 'The project is not fully paid yet.',
  noemail: 'The client has no email address in the system. Send the receipt on WhatsApp instead.',
  off: 'Email is not set up on the server yet.',
  failed: 'The email could not be sent. Please try again.',
};

router.get('/project/:id', requireAuth, async (req, res) => {
  if (!STAFF.includes(req.user.role)) return res.status(403).json({ message: 'Not allowed.' });
  try {
    const r = await getReceipt(req.params.id);
    if (!r) return res.status(404).json({ message: 'Project not found.' });
    res.json(r);
  } catch (err) { res.status(400).json({ message: err.message }); }
});

router.post('/project/:id/send', requireAuth, async (req, res) => {
  if (!STAFF.includes(req.user.role)) return res.status(403).json({ message: 'Not allowed.' });
  try {
    const r = await sendProjectReceipt(req.params.id, { force: true });
    if (!r.sent) return res.status(400).json({ message: REASONS[r.reason] || 'The receipt was not sent.' });
    res.json(r);
  } catch (err) { res.status(400).json({ message: err.message }); }
});

module.exports = router;
