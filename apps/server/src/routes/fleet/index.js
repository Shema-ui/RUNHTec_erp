// Fleet module router. Mounted at the root of the app (see index.js). Every fleet path starts with
// /api/fleet, and the gate below only applies to those paths, so the rest of the ERP is unaffected.
const express = require('express');
const { requireAuth } = require('../../auth');
const { requireFleet } = require('../../fleet/access');
const { fleetErrorHandler } = require('../../fleet/http');

const router = express.Router();

router.use('/api/fleet', requireAuth, requireFleet);
router.use(require('./dashboard'));
router.use(require('./vehicles'));
router.use(require('./money'));
router.use(require('./service'));
// Errors from fleet routes are answered here, with messages written for the user.
router.use('/api/fleet', fleetErrorHandler);

module.exports = router;
