// Who may use the fleet module. Admins always can. Others need the "Fleet access" switch,
// which a Super Administrator sets on the Users page.

function hasFleetAccess(user) {
  return Boolean(user) && (['super_admin', 'admin'].includes(user.role) || Number(user.can_manage_fleet) === 1);
}

function requireFleet(req, res, next) {
  if (!hasFleetAccess(req.user)) {
    return res.status(403).json({ message: 'You do not have access to the fleet module. Ask an administrator.' });
  }
  next();
}

module.exports = { hasFleetAccess, requireFleet };
