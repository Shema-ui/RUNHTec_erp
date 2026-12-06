// Fleet module router. Mounted at the root of the app (see index.js). Every fleet path starts with
// /api/fleet, and the staff gate below only applies to those paths, so the rest of the ERP is unaffected.
const express = require('express');
const { requireAuth } = require('../../auth');
const { requireFleet } = require('../../fleet/access');
const { fleetErrorHandler } = require('../../fleet/http');

const router = express.Router();

// Rider portal: public, protected by each rider's private link. Must come before the staff gate.
router.use(require('./portal'));

router.use('/api/fleet', requireAuth, requireFleet);
router.use(require('./dashboard'));
router.use(require('./vehicles'));
router.use(require('./money'));
router.use(require('./service'));
router.use(require('./contracts'));
// Errors from fleet routes are answered here, with messages written for the user.
router.use('/api/fleet', fleetErrorHandler);

module.exports = router;
