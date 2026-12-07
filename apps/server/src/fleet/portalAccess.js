// Rider access switch. Riders are off for now: only staff use the fleet module.
// Set FLEET_RIDER_PORTAL=on to turn rider access on later. It is off unless set to "on".
const pool = require('../db');

const riderPortalEnabled = () => String(process.env.FLEET_RIDER_PORTAL || '').trim().toLowerCase() === 'on';

// While riders are off, every existing private link is revoked for good. The stored hashes are cleared,
// so turning the switch on later does not bring old links back. Riders get new links when access is on.
async function revokeRiderLinksIfOff() {
  if (riderPortalEnabled()) return 0;
  const [res] = await pool.query('UPDATE fleet_riders SET portal_token_hash = NULL WHERE portal_token_hash IS NOT NULL');
  return res.affectedRows;
}

module.exports = { riderPortalEnabled, revokeRiderLinksIfOff };
