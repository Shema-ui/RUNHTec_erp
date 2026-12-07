// Approval chain for money records. A project cost, invoice or payment cannot be
// sent, paid or counted until every step is done, in order:
//   1. accountant (an accountant or the super administrator can do this step)
//   2. super_admin (final approval, only the super administrator)
// Each action is stored as one row in approval_events, so the trail is kept.
// The record's own fields (status, approved, paid) can only change through here.
const pool = require('./db');
const { genId } = require('./idGen');
const { notifyRoles, notifyUsers } = require('./notify');
const { CREDIT_METHOD, rewardForPayment, spendForPayment } = require('./referrals');
const { syncInvoicePayments } = require('./invoicePayments');

const CHAIN = ['accountant', 'super_admin'];
const WHO = {
  accountant: ['accountant', 'super_admin'],
  super_admin: ['super_admin'],
};
// Accountants and the super administrator preparing a record count as its accountant step.
const PREPARERS = ['accountant', 'super_admin'];
const LABEL = { project_costs: 'Project cost', invoices: 'Invoice', payments: 'Payment' };
const REF = { project_costs: 'description', invoices: 'invoice_number', payments: 'reference' };
// Fields that change what the money is. Changing them after approval starts the chain again.
const MATERIAL = {
  project_costs: ['amount', 'unit_cost', 'quantity', 'contractor', 'project'],
  invoices: ['items', 'total', 'subtotal', 'tax_rate', 'tax_amount', 'discount_amount', 'client'],
  payments: ['amount', 'invoice', 'method'],
};
const RESET_EVENTS = ['submitted', 'changed', 'rejected'];

const isEntity = (name) => Object.prototype.hasOwnProperty.call(LABEL, name);
const sameValue = (a, b) => {
  const norm = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : (v === null || v === undefined ? '' : (!Number.isNaN(Number(v)) && String(v).trim() !== '' ? Number(v) : String(v))));
  return norm(a) === norm(b);
};
const actorFields = (actor) => ({
  actor: actor?.id || null,
  actor_name: actor ? (actor.name || actor.email || '') : 'System',
  actor_role: actor?.role || 'system',
});

async function insertEvent(db, entity, entityId, event, step, actor, note = '') {
  await db.query(
    'INSERT INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [genId(), entity, entityId, event, step, ...Object.values(actorFields(actor)), String(note || '').slice(0, 500)]
  );
}

async function loadEvents(db, entity, entityId) {
  const [rows] = await db.query('SELECT * FROM approval_events WHERE entity = ? AND entity_id = ? ORDER BY created, id', [entity, entityId]);
  return rows;
}

// Work out where a record is, from its events. Only events after the last
// submission, change or return count, so an old approval never carries over.
// A return, change or new submission restarts the steps, but the record stays in the
// queue, and the return note stays visible until the steps are approved again.
function evaluate(events) {
  let start = -1;
  events.forEach((e, i) => { if (RESET_EVENTS.includes(e.event)) start = i; });
  const reset = start >= 0 ? events[start] : null;
  const cycle = events.slice(start + 1);
  const done = {};
  for (const e of cycle) if (e.event === 'approved' && e.step) done[e.step] = e;
  const next = CHAIN.find((s) => !done[s]) || null;
  const submitted = events.filter((e) => e.event === 'submitted').pop() || null;
  const returned = reset && reset.event === 'rejected' ? reset : null;
  return {
    submitted: Boolean(submitted),
    submitted_by: submitted?.actor_name || '',
    submitted_by_id: submitted?.actor || null,
    complete: CHAIN.every((s) => done[s]),
    next,
    steps: CHAIN.map((s) => ({ step: s, done: Boolean(done[s]), by: done[s]?.actor_name || '', at: done[s]?.created || null })),
    returned: returned ? { by: returned.actor_name, at: returned.created, note: returned.note } : null,
  };
}

async function status(entity, entityId, db = pool) {
  return evaluate(await loadEvents(db, entity, entityId));
}

// Several records at once, for the approvals queue.
async function statusMany(entity, ids, db = pool) {
  const out = new Map();
  if (!ids.length) return out;
  const [rows] = await db.query('SELECT * FROM approval_events WHERE entity = ? AND entity_id IN (?) ORDER BY created, id', [entity, ids]);
  const grouped = new Map();
  for (const r of rows) { if (!grouped.has(r.entity_id)) grouped.set(r.entity_id, []); grouped.get(r.entity_id).push(r); }
  for (const id of ids) out.set(id, evaluate(grouped.get(id) || []));
  return out;
}

// A record was created (or prepared) by someone. Accountants preparing it also
// count as the accountant step, so they are not asked to approve their own work.
async function submit(entity, entityId, actor, db = pool) {
  await insertEvent(db, entity, entityId, 'submitted', '', actor, '');
  if (actor && PREPARERS.includes(actor.role)) {
    await insertEvent(db, entity, entityId, 'approved', 'accountant', actor, 'Prepared by finance');
  }
}

// The record was changed in a way that changes the money. Approval starts again.
async function recordChange(entity, entityId, actor, db = pool) {
  await insertEvent(db, entity, entityId, 'changed', '', actor, 'Changed after approval steps');
}

// Message for why a move is blocked, or null when the chain allows it.
function blockedMessage(entity, st) {
  if (st.complete) return null;
  if (st.returned) return `${LABEL[entity]} was returned: ${st.returned.note || 'see the approval history'}. It needs approval again.`;
  if (!st.submitted) return `${LABEL[entity]} has not been submitted for approval yet.`;
  return `${LABEL[entity]} needs approval first: waiting for ${st.next === 'super_admin' ? 'the Super Administrator' : 'the accountant'}.`;
}

// Stops the record fields that must follow the chain, and checks the moves.
// Returns { problem, material } where problem is an error message or null.
async function checkUpdate(entity, before, body, db = pool) {
  let material = false;
  if (MATERIAL[entity]) {
    material = MATERIAL[entity].some((k) => k in body && !sameValue(before[k], body[k]));
  }
  const sentLike = (entity === 'invoices' && ['sent', 'paid'].includes(before.status))
    || (entity === 'payments' && before.status === 'completed')
    || (entity === 'project_costs' && Number(before.paid));
  if (material && sentLike) {
    return { problem: `${LABEL[entity]} has already been ${entity === 'invoices' ? 'sent' : entity === 'payments' ? 'completed' : 'paid'}. Cancel it and issue a new one instead of changing it.`, material };
  }
  if (entity === 'project_costs') {
    delete body.approved_by_name;
    if ('approved' in body && !sameValue(before.approved, body.approved)) {
      return { problem: 'Costs are approved on the Approvals page, not here.', material };
    }
    delete body.approved;
    if ('paid' in body && Number(body.paid) && !Number(before.paid)) {
      const st = await status(entity, before.id, db);
      const msg = blockedMessage(entity, st);
      if (msg) return { problem: `This cost can be paid only after its approvals are complete. ${msg}`, material };
    }
  }
  if (entity === 'invoices' && 'status' in body && body.status !== before.status && ['sent', 'paid'].includes(body.status)) {
    const st = await status(entity, before.id, db);
    const msg = blockedMessage(entity, st);
    if (msg) return { problem: `This invoice cannot be ${body.status === 'sent' ? 'sent' : 'marked paid'} yet. ${msg}`, material };
  }
  if (entity === 'payments' && 'status' in body && body.status !== before.status && body.status === 'completed') {
    return { problem: 'Payments are completed only after the Super Administrator approves them.', material };
  }
  return { problem: null, material };
}

// A new record: force it into the chain's starting state.
function prepareCreate(entity, body) {
  if (entity === 'project_costs') { body.approved = 0; body.approved_by_name = ''; body.paid = 0; }
  if (entity === 'invoices' && ['sent', 'paid'].includes(body.status)) body.status = 'draft';
  if (entity === 'payments' && body.status === 'completed') body.status = 'pending';
}

// Super administrator's final approval: apply the effects that were held back.
async function finalize(entity, entityId, actor) {
  if (entity === 'project_costs') {
    await pool.query('UPDATE project_costs SET approved = 1, approved_by_name = ? WHERE id = ?', [actor.name || actor.email || '', entityId]);
  }
  if (entity === 'payments') {
    const [rows] = await pool.query('SELECT * FROM payments WHERE id = ?', [entityId]);
    const p = rows[0];
    if (!p) return null;
    if (p.method === CREDIT_METHOD) {
      const problem = await spendForPayment(p);
      if (problem) return problem;
    }
    await pool.query("UPDATE payments SET status = 'completed' WHERE id = ?", [entityId]);
    const [fresh] = await pool.query('SELECT * FROM payments WHERE id = ?', [entityId]);
    if (fresh[0].method !== CREDIT_METHOD) await rewardForPayment(fresh[0]).catch((e) => console.error('referral reward failed:', e.message));
    await syncInvoicePayments(fresh[0].invoice).catch((e) => console.error('invoice status sync failed:', e.message));
  }
  return null;
}

// Approve or return a step. Returns { ok, status, error } where error is a message.
async function decide(entity, entityId, actor, decision, note = '') {
  if (!isEntity(entity)) return { ok: false, code: 404, error: 'Unknown record type.' };
  const [recs] = await pool.query(`SELECT * FROM \`${entity}\` WHERE id = ?`, [entityId]);
  if (!recs[0]) return { ok: false, code: 404, error: 'Record not found.' };
  const st = await status(entity, entityId);
  if (!st.submitted) return { ok: false, code: 409, error: 'This record has not been submitted for approval.' };
  if (st.complete) return { ok: false, code: 409, error: 'This record is already fully approved.' };
  const step = st.next;
  if (!WHO[step].includes(actor.role)) return { ok: false, code: 403, error: step === 'super_admin' ? 'Only the Super Administrator can give the final approval.' : 'Only the accountant or the Super Administrator can approve this step.' };
  if (step === 'accountant' && st.submitted_by_id && st.submitted_by_id === actor.id && actor.role !== 'super_admin') {
    return { ok: false, code: 403, error: 'Someone else must approve this. You prepared it.' };
  }
  if (decision === 'reject') {
    await insertEvent(pool, entity, entityId, 'rejected', step, actor, note);
    await notifySubmitter(entity, entityId, st, `${LABEL[entity]} ${recs[0][REF[entity]] || ''} was returned by ${actor.name || 'finance'}${note ? `: ${note}` : ''}.`);
    return { ok: true, status: await status(entity, entityId) };
  }
  await insertEvent(pool, entity, entityId, 'approved', step, actor, note);
  const after = await status(entity, entityId);
  if (after.complete) {
    const problem = await finalize(entity, entityId, actor);
    if (problem) {
      // Could not apply (for example not enough referral credit): take the approval back.
      await insertEvent(pool, entity, entityId, 'rejected', step, actor, problem);
      return { ok: false, code: 400, error: problem };
    }
    await notifySubmitter(entity, entityId, after, `${LABEL[entity]} ${recs[0][REF[entity]] || ''} is fully approved by ${actor.name || 'the Super Administrator'}.`);
    return { ok: true, status: await status(entity, entityId) };
  }
  await notifyRoles(['super_admin'], 'approval', `${LABEL[entity]} ${recs[0][REF[entity]] || ''} is approved by ${actor.name || 'finance'} and waits for your final approval.`, `/approvals`).catch(() => {});
  return { ok: true, status: after };
}

async function notifySubmitter(entity, entityId, st, text) {
  if (st.submitted_by_id) await notifyUsers([st.submitted_by_id], 'approval', text, '/approvals').catch(() => {});
}

// Records waiting for this user's step (for the approvals page).
async function queueFor(user) {
  const steps = CHAIN.filter((s) => WHO[s].includes(user.role));
  const out = [];
  for (const entity of Object.keys(LABEL)) {
    const where = entity === 'project_costs' ? 'approved = 0' : entity === 'invoices' ? "status = 'draft'" : "status = 'pending'";
    const [rows] = await pool.query(`SELECT * FROM \`${entity}\` WHERE ${where} ORDER BY created DESC LIMIT 200`);
    const map = await statusMany(entity, rows.map((r) => r.id));
    for (const r of rows) {
      const st = map.get(r.id);
      if (!st || !st.submitted || st.complete) continue;
      if (!steps.includes(st.next)) continue;
      out.push({ entity, id: r.id, label: LABEL[entity], ref: r[REF[entity]] || r.id, amount: r.amount ?? r.total ?? 0, currency: r.currency || '', next: st.next, submitted_by: st.submitted_by, created: r.created });
    }
  }
  return out;
}

module.exports = {
  CHAIN, LABEL, isEntity, status, statusMany, submit, recordChange, checkUpdate, prepareCreate, decide, queueFor, blockedMessage, evaluate, sameValue,
};
