// Rider access switch. Riders are ON in the code. To switch them off without a code change,
// set FLEET_RIDER_PORTAL=off on the server.
const pool = require('../db');

const RIDER_PORTAL_ON = true;
const riderPortalEnabled = () => String(process.env.FLEET_RIDER_PORTAL || '').trim().toLowerCase() !== 'off' && RIDER_PORTAL_ON;

// While riders are off, every existing private link is revoked for good. The stored hashes are cleared,
// so turning the switch on later does not bring old links back. Riders get new links when access is on.
async function revokeRiderLinksIfOff() {
  if (riderPortalEnabled()) return 0;
  const [res] = await pool.query('UPDATE fleet_riders SET portal_token_hash = NULL WHERE portal_token_hash IS NOT NULL');
  return res.affectedRows;
}

module.exports = { riderPortalEnabled, revokeRiderLinksIfOff };
