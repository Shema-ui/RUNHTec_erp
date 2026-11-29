// Payment receipt for a fully paid project. It is emailed to the client once,
// and staff can send the same text on WhatsApp with one tap (free: the message
// is opened in WhatsApp and sent by the staff member; no paid WhatsApp API).
// Only client-facing amounts are included: no costs, margins or supplier names.
const pool = require('./db');
const { emailEnabled, sendEmail } = require('./mailer');
const { renderEmail } = require('./emailLayout');
const { recipientFor, phoneFor } = require('./clientContact');

const money = (v, cur) => `${cur || 'RWF'} ${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

// Returns the project plus its invoices and payments once every invoice on it is paid.
async function receiptData(projectId) {
  const [[p]] = await pool.query('SELECT id, code, title, client, currency, receipt_sent_at, receipt_sent_to FROM projects WHERE id = ?', [projectId]);
  if (!p) return null;
  const [invoices] = await pool.query(
    "SELECT id, invoice_number, total, currency, status, invoice_date, bill_to_email, bill_to_phone FROM invoices WHERE project = ? AND status NOT IN ('draft','cancelled') ORDER BY invoice_date, invoice_number",
    [projectId]
  );
  if (!invoices.length || invoices.some((i) => i.status !== 'paid')) return { project: p, fullyPaid: false };
  const [payments] = await pool.query(
    "SELECT invoice, amount FROM payments WHERE invoice IN (?) AND status = 'completed'",
    [invoices.map((i) => i.id)]
  );
  const currency = invoices[0].currency || p.currency || 'RWF';
  const total = invoices.reduce((s, i) => s + (Number(i.total) || 0), 0);
  const paid = payments.reduce((s, x) => s + (Number(x.amount) || 0), 0);
  return { project: p, fullyPaid: true, invoices, payments, total, paid, currency, last: invoices[invoices.length - 1] };
}

async function contactFor(d) {
  const to = await recipientFor({ client: d.project.client, bill_to_email: d.last.bill_to_email });
  const phone = await phoneFor({ client: d.project.client, bill_to_phone: d.last.bill_to_phone });
  return { to, phone };
}

function receiptEmail(d) {
  const p = d.project;
  const paidOn = (inv) => d.payments.filter((x) => x.invoice === inv.id).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const details = [
    ['Project', `${p.code} · ${p.title}`],
    ...d.invoices.map((inv) => [`Invoice ${inv.invoice_number}`, `${money(paidOn(inv), d.currency)} received of ${money(inv.total, inv.currency)}`]),
    ['Total received', money(d.paid, d.currency)],
    ['Balance outstanding', money(Math.max(0, d.total - d.paid), d.currency)],
  ];
  return renderEmail({
    greeting: 'Dear RUNHTec Customer,',
    paragraphs: [`Thank you. Project ${p.code} (${p.title}) is now fully paid. Your payment receipt is below. Please keep this email for your records.`],
    details,
    closing: ['If you need a receipt with different details, reply to this email and we will send it to you.'],
  });
}

function receiptWhatsapp(d) {
  const p = d.project;
  return [
    'Dear RUNHTec Customer,',
    '',
    `Thank you. Project ${p.code} (${p.title}) is now fully paid.`,
    '',
    ...d.invoices.map((inv) => `• Invoice ${inv.invoice_number}: ${money(inv.total, inv.currency)}, paid in full`),
    '',
    `Total received: ${money(d.paid, d.currency)}`,
    'Thank you for working with RUNHTec Contractors Ltd.',
  ].join('\n');
}

// What the staff screen needs: status, who it goes to, and the WhatsApp link.
async function getReceipt(projectId) {
  const d = await receiptData(projectId);
  if (!d) return null;
  if (!d.fullyPaid) return { fullyPaid: false };
  const { to, phone } = await contactFor(d);
  const text = receiptWhatsapp(d);
  return {
    fullyPaid: true,
    paid: d.paid,
    currency: d.currency,
    to,
    emailed_at: d.project.receipt_sent_at || null,
    emailed_to: d.project.receipt_sent_to || '',
    whatsapp: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : '',
    email_enabled: emailEnabled(),
  };
}

// Emails the receipt. Sends once per project unless force is set (manual resend).
async function sendProjectReceipt(projectId, { force = false } = {}) {
  const d = await receiptData(projectId);
  if (!d || !d.fullyPaid) return { sent: false, reason: 'not_paid' };
  if (d.project.receipt_sent_at && !force) return { sent: false, reason: 'already' };
  const { to } = await contactFor(d);
  if (!to) return { sent: false, reason: 'noemail' };
  if (!emailEnabled()) return { sent: false, reason: 'off' };
  const { text, html } = receiptEmail(d);
  const ok = await sendEmail({ to, subject: `Payment receipt ${d.project.code} from RUNHTec Contractors`, text, html });
  if (!ok) return { sent: false, reason: 'failed' };
  await pool.query('UPDATE projects SET receipt_sent_at = UTC_TIMESTAMP(), receipt_sent_to = ? WHERE id = ?', [to, projectId]);
  return { sent: true, to };
}

// Called whenever an invoice becomes paid. Does nothing until every invoice on the project is paid.
async function sendReceiptIfFullyPaid(projectId) {
  if (!projectId) return { sent: false, reason: 'no_project' };
  try {
    return await sendProjectReceipt(projectId);
  } catch (err) {
    console.error('receipt email failed:', err.message);
    return { sent: false, reason: 'error' };
  }
}

module.exports = { getReceipt, sendProjectReceipt, sendReceiptIfFullyPaid };
