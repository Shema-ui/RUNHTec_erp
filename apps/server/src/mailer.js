// Outgoing email without extra packages, using a FREE email service's web API.
// Set ONE of these on Render (Environment):
//   BREVO_API_KEY   — brevo.com free plan (300 emails/day). Also set MAIL_FROM
//                     to an address you verified in Brevo (e.g. your Gmail).
//   RESEND_API_KEY  — resend.com free plan. MAIL_FROM must be on a domain you
//                     verified in Resend.
// MAIL_FROM_NAME is optional (defaults to "RUNHTec Contractors").
// With neither key set, email is simply switched off and nothing breaks.

const pool = require('./db');

// The company inbox (Settings → Email): gets a CC of every email the system sends
// and receives the clients' replies. Read from the database, remembered for a minute.
let inboxCache = { at: 0, value: '' };
async function companyInbox() {
  if (Date.now() - inboxCache.at < 60 * 1000) return inboxCache.value;
  let value = '';
  try {
    const [rows] = await pool.query('SELECT company_inbox FROM company_settings LIMIT 1');
    const v = String(rows[0]?.company_inbox || '').trim();
    if (/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(v)) value = v;
  } catch (_) { /* column missing or database busy: send without it */ }
  inboxCache = { at: Date.now(), value };
  return value;
}

const FROM = () => process.env.MAIL_FROM || '';
const FROM_NAME = () => process.env.MAIL_FROM_NAME || 'RUNHTec Contractors';

function emailEnabled() {
  return Boolean(FROM() && (process.env.BREVO_API_KEY || process.env.RESEND_API_KEY));
}

// to / cc: one address or a list. attachments: [{ name, content (base64) }].
// replyTo: where replies go (defaults to MAIL_FROM).
// copyInbox: true (quotation and invoice emails only) blind-copies the company inbox and sends replies there.
async function sendEmail({ to, cc, subject, text, html, attachments, replyTo, copyInbox }) {
  const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).trim()).filter(Boolean);
  const toList = list(to); const ccList = list(cc);
  let inbox = copyInbox ? await companyInbox() : '';
  if (inbox && [...toList, ...ccList].some((x) => x.toLowerCase() === inbox.toLowerCase())) inbox = '';
  if (copyInbox && !replyTo) replyTo = (await companyInbox()) || undefined;
  if (!emailEnabled() || !toList.length) return false;
  const files = (attachments || []).filter((a) => a && a.name && a.content);
  const htmlBody = html || `<pre style="font-family:inherit">${String(text).replace(/</g, '&lt;')}</pre>`;
  try {
    let res;
    if (process.env.BREVO_API_KEY) {
      res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: FROM(), name: FROM_NAME() },
          to: toList.map((email) => ({ email })),
          ...(ccList.length ? { cc: ccList.map((email) => ({ email })) } : {}),
          ...(inbox ? { bcc: [{ email: inbox }] } : {}),
          replyTo: { email: replyTo || FROM() },
          subject, textContent: text, htmlContent: htmlBody,
          ...(files.length ? { attachment: files.map((a) => ({ name: a.name, content: a.content })) } : {}),
        }),
      });
    } else {
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: `${FROM_NAME()} <${FROM()}>`, to: toList, ...(ccList.length ? { cc: ccList } : {}), ...(inbox ? { bcc: [inbox] } : {}),
          reply_to: replyTo || FROM(), subject, text, html: htmlBody,
          ...(files.length ? { attachments: files.map((a) => ({ filename: a.name, content: a.content })) } : {}),
        }),
      });
    }
    if (!res.ok) { console.error('email failed:', res.status, (await res.text()).slice(0, 300)); return false; }
    return true;
  } catch (err) {
    console.error('email failed:', err.message);
    return false;
  }
}

module.exports = { emailEnabled, sendEmail };
