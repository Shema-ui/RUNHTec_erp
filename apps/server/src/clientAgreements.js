// When a client accepts a quotation in the app: a simple agreement is made from
// the quotation's terms (the client's typed name and the time are the signature),
// and a draft invoice is created that waits for approval (approvals.js).
// The agreement text is a template and must be reviewed by a lawyer before wide use.
const crypto = require('crypto');
const { genId } = require('./idGen');
const { nextNumber, todayKigali } = require('./jobs');
const approvals = require('./approvals');

const money = (cur, v) => `${cur || 'RWF'} ${Number(v || 0).toLocaleString('en-US')}`;
const parseList = (v) => {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') return [];
  try { const x = JSON.parse(v || '[]'); return Array.isArray(x) ? x : []; } catch (_) { return []; }
};
const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

function agreementText({ quote, clientName, signedName, signedAt }) {
  const items = parseList(quote.items);
  const scope = items.length
    ? items.map((it, i) => `   ${i + 1}. ${it.description || 'Item'}: ${it.quantity || 1} x ${money(quote.currency, it.unit_price)} = ${money(quote.currency, it.amount)}`).join('\n')
    : '   As described in the quotation.';
  const terms = String(quote.terms_conditions || '').trim();
  return [
    'SERVICE AGREEMENT (template, needs lawyer review)',
    '',
    `Quotation: ${quote.number}`,
    `Client: ${clientName || quote.bill_to_company || quote.bill_to_name || ''}`,
    'Provider: RUNHTec',
    '',
    '1. Scope. The Provider will carry out the work in the accepted quotation:',
    scope,
    '',
    `2. Price. Total ${money(quote.currency, quote.total)}, including tax of ${money(quote.currency, quote.tax_amount)} and after any discount of ${money(quote.currency, quote.discount_amount)}.`,
    '   The Client pays against the invoice issued for this agreement.',
    '',
    '3. Changes. Any change to the scope or the price must be agreed in writing by both parties.',
    '',
    `4. Terms. ${terms || 'The standard RUNHTec terms apply.'}`,
    '',
    `5. Signature. Signed electronically by the Client by typing their full name: ${signedName}, on ${signedAt}.`,
  ].join('\n');
}

// Runs inside the caller's transaction (conn). Returns the new ids and numbers.
async function createForAcceptance(conn, quote, { name, ip, agent }) {
  const [cl] = await conn.query('SELECT company_name FROM clients WHERE id = ?', [quote.client]);
  const [pr] = await conn.query('SELECT id FROM projects WHERE quotation = ? ORDER BY created LIMIT 1', [quote.id]);
  const project = pr[0]?.id || null;
  const signedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const body = agreementText({ quote, clientName: cl[0]?.company_name, signedName: name, signedAt });
  const agreementId = genId();
  await conn.query(
    'INSERT INTO client_agreements (id, client, quotation, project, title, body, content_hash, signed_name, signed_at, signed_ip, signed_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?, ?)',
    [agreementId, quote.client, quote.id, project, `Service agreement for ${quote.number}`, body, sha256(body), name, String(ip || '').slice(0, 64), String(agent || '').slice(0, 300)]
  );

  const invoiceId = genId();
  const invoiceNumber = await nextNumber('invoices', 'invoice_number', 'INV');
  const items = parseList(quote.items);
  await conn.query(
    `INSERT INTO invoices (id, invoice_number, business, client, quotation, project, bill_to_name, bill_to_company, bill_to_address, bill_to_email, bill_to_phone,
       invoice_date, due_date, payment_terms, items, subtotal, tax_rate, tax_amount, discount_amount, total, currency, notes, terms_conditions, status, created_by_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
    [invoiceId, invoiceNumber, quote.business || 'runhtec', quote.client, quote.id, project,
      quote.bill_to_name || '', quote.bill_to_company || cl[0]?.company_name || '', quote.bill_to_address || '', quote.bill_to_email || '', quote.bill_to_phone || '',
      todayKigali(), JSON.stringify(items), quote.subtotal || 0, quote.tax_rate || 0, quote.tax_amount || 0, quote.discount_amount || 0, quote.total || 0,
      quote.currency || 'RWF', `Created from accepted quotation ${quote.number}`, quote.terms_conditions || '', `Accepted by ${name}`]
  );
  await approvals.submit('invoices', invoiceId, null, conn);
  return { agreementId, invoiceId, invoiceNumber, project };
}

module.exports = { createForAcceptance, agreementText, sha256 };
