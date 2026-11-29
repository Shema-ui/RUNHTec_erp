// Finds a client's email and WhatsApp/phone number for documents and receipts:
// the one on the document first, then the client's primary contact, then their app login.
const pool = require('./db');

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const realEmail = (e) => EMAIL.test(String(e || '').trim()) && !/\.runhtec\.local$/i.test(String(e).trim());
const splitList = (v) => (Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean);

// The client's email: the one on the document, else the client's primary contact, else their app login.
async function recipientFor(doc) {
  if (realEmail(doc.bill_to_email)) return String(doc.bill_to_email).trim().toLowerCase();
  if (!doc.client) return '';
  const [contacts] = await pool.query('SELECT email FROM client_contacts WHERE client = ? ORDER BY is_primary DESC, created', [doc.client]);
  const c = contacts.find((x) => realEmail(x.email));
  if (c) return c.email.trim().toLowerCase();
  const [users] = await pool.query("SELECT email FROM users WHERE role = 'client' AND client = ? AND status = 'active'", [doc.client]);
  const u = users.find((x) => realEmail(x.email));
  return u ? u.email.trim().toLowerCase() : '';
}

// The client's phone for WhatsApp: the one on the document, else the primary contact, else their app login.
async function phoneFor0(doc) {
  const digits = (v) => String(v || '').replace(/[^\d+]/g, '');
  if (digits(doc.bill_to_phone).replace(/\D/g, '').length >= 9) return digits(doc.bill_to_phone);
  if (doc.client) {
    const [contacts] = await pool.query('SELECT mobile, whatsapp FROM client_contacts WHERE client = ? ORDER BY is_primary DESC, created', [doc.client]);
    const c = contacts.find((x) => digits(x.whatsapp || x.mobile).replace(/\D/g, '').length >= 9);
    if (c) return digits(c.whatsapp || c.mobile);
    const [users] = await pool.query("SELECT phone FROM users WHERE role = 'client' AND client = ? AND status = 'active' AND phone IS NOT NULL AND phone <> ''", [doc.client]);
    if (users[0]) return digits(users[0].phone);
  }
  return '';
}

// WhatsApp (wa.me) needs the international form with no + or spaces: 0788… and 788… become 250788…
function waNumber(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('0')) d = `250${d.slice(1)}`;
  else if (d.length === 9) d = `250${d}`;
  return d.length >= 9 ? d : '';
}

async function phoneFor(doc) {
  return waNumber(await phoneFor0(doc));
}

module.exports = { realEmail, splitList, recipientFor, phoneFor, waNumber };
