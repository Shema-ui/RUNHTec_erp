// Who may use the Avelou Cafe section. Admins always can. Other staff need the "Avelou Cafe" switch,
// which a Super Administrator sets on the Users page. Clients and vendors never can.
const isAdmin = (user) => ['super_admin', 'admin'].includes(user?.role);

function hasCafeAccess(user) {
  if (!user || ['client', 'vendor'].includes(user.role)) return false;
  return isAdmin(user) || Number(user.can_manage_cafe) === 1;
}

function requireCafe(req, res, next) {
  if (!hasCafeAccess(req.user)) {
    return res.status(403).json({ message: 'You do not have access to Avelou Cafe. Ask an administrator.' });
  }
  next();
}

module.exports = { hasCafeAccess, requireCafe, isAdmin };
