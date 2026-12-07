// Fleet route helpers: errors that are safe to show, input checks, and async error forwarding.

class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.expose = true; // written for the user, so it may be shown
  }
}

// Express 4 does not catch rejected promises from async handlers. This passes them to the error handler.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Answers with the message for user-facing errors, and a generic message for everything else.
function fleetErrorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err.code === 'ER_DUP_ENTRY') {
    const key = String(err.sqlMessage || '');
    if (key.includes('uq_fleet_payment_ref')) {
      return res.status(409).json({ message: 'This transaction reference has already been recorded. Check for a duplicate before saving again.' });
    }
    return res.status(409).json({ message: 'This record already exists. Check unique fields such as the registration number, national ID or reference.' });
  }
  if (err.code === 'ER_NO_REFERENCED_ROW_2') {
    return res.status(400).json({ message: 'The selected motorcycle, rider or user could not be found.' });
  }
  if (err.expose && err.status) return res.status(err.status).json({ message: err.message });
  console.error('[fleet]', err);
  return res.status(500).json({ message: 'Something went wrong in the fleet module. Please try again.' });
}

module.exports = { ValidationError, wrap, fleetErrorHandler };
