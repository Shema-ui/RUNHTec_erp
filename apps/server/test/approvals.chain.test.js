// Runs approvals.js against an in-memory stub of the database. No real DB needed.
const Module = require('module');
const path = require('path');
const SRV = path.join(__dirname, '..', 'src');
const events = [];
let rec = {};
let seq = 0;
const pool = {
  async query(sql, params = []) {
    if (/FROM approval_events WHERE entity = \? AND entity_id = \?/.test(sql)) return [events.filter((e) => e.entity === params[0] && e.entity_id === params[1])];
    if (/INSERT INTO approval_events/.test(sql)) {
      const [id, entity, entity_id, event, step, actor, actor_name, actor_role, note] = params;
      events.push({ id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created: `t${String(++seq).padStart(4, '0')}` });
      return [{ affectedRows: 1 }];
    }
    if (/SELECT \* FROM `(\w+)` WHERE id = \?/.test(sql)) return [[rec[params[0]] || null].filter(Boolean)];
    return [[{ affectedRows: 1 }]];
  },
};
const fakes = {
  [path.join(SRV, 'db.js')]: pool,
  [path.join(SRV, 'idGen.js')]: { genId: () => `g${String(++seq).padStart(6, '0')}` },
  [path.join(SRV, 'notify.js')]: { notifyRoles: async () => {}, notifyUsers: async () => {}, notifyClient: async () => {} },
  [path.join(SRV, 'referrals.js')]: { CREDIT_METHOD: 'Referral credit', rewardForPayment: async () => {}, spendForPayment: async () => null },
  [path.join(SRV, 'invoicePayments.js')]: { syncInvoicePayments: async () => {} },
};
const origLoad = Module._load;
Module._load = function (req, parent, isMain) {
  const full = parent ? Module._resolveFilename(req, parent) : req;
  if (fakes[full]) return fakes[full];
  return origLoad.apply(this, arguments);
};
const A = require(path.join(SRV, 'approvals.js'));
let fails = 0;
const ok = (cond, name) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`); if (!cond) fails++; };
const acct = { id: 'U_ACC', name: 'Ann Accountant', role: 'accountant' };
const sup = { id: 'U_SUP', name: 'Sam Super', role: 'super_admin' };
const pm = { id: 'U_PM', name: 'Pat PM', role: 'project_manager' };
const reset = () => { events.length = 0; seq = 0; };

(async () => {
  // 1. Project cost: PM submits, accountant approves, super approves.
  reset(); rec.c1 = { id: 'c1', approved: 0, amount: 100, paid: 0, description: 'Cable' };
  await A.submit('project_costs', 'c1', pm);
  let st = await A.status('project_costs', 'c1');
  ok(st.submitted && st.next === 'accountant' && !st.complete, '1a PM submission waits for accountant');
  let r = await A.decide('project_costs', 'c1', pm, 'approve');
  ok(!r.ok && r.code === 403, '1b PM cannot approve their own cost');
  r = await A.decide('project_costs', 'c1', acct, 'approve');
  ok(r.ok && r.status.next === 'super_admin', '1c accountant approves, super is next');
  r = await A.decide('project_costs', 'c1', acct, 'approve');
  ok(!r.ok && r.code === 403, '1d accountant cannot give the final approval');
  r = await A.decide('project_costs', 'c1', sup, 'approve');
  ok(r.ok && r.status.complete, '1e super gives final approval; chain complete');

  // 2. Invoice prepared by accountant: prepare counts as accountant step.
  reset(); rec.i1 = { id: 'i1', status: 'draft', total: 500 };
  await A.submit('invoices', 'i1', acct);
  st = await A.status('invoices', 'i1');
  ok(st.next === 'super_admin', '2a accountant preparing counts as their step');
  let gate = await A.checkUpdate('invoices', { id: 'i1', status: 'draft', total: 500 }, { status: 'sent' });
  ok(gate.problem && /needs approval/.test(gate.problem), '2b cannot send before super approves');
  r = await A.decide('invoices', 'i1', sup, 'approve');
  ok(r.ok && r.status.complete, '2c super approval completes it');
  gate = await A.checkUpdate('invoices', { id: 'i1', status: 'draft', total: 500 }, { status: 'sent' });
  ok(!gate.problem, '2d can send after full approval');

  // 3. Quote-created invoice by the system: accountant must approve first.
  reset(); rec.i2 = { id: 'i2', status: 'draft', total: 900 };
  await A.submit('invoices', 'i2', null);
  st = await A.status('invoices', 'i2');
  ok(st.next === 'accountant' && st.submitted_by === 'System', '3a system-created invoice needs accountant first');
  r = await A.decide('invoices', 'i2', sup, 'approve');
  ok(r.ok && r.status.next === 'super_admin', '3b super can do the accountant step, then final is still needed');

  // 4. Material change after approval restarts the chain.
  reset(); rec.c2 = { id: 'c2', approved: 0, amount: 100, paid: 0 };
  await A.submit('project_costs', 'c2', pm);
  await A.decide('project_costs', 'c2', acct, 'approve');
  await A.decide('project_costs', 'c2', sup, 'approve');
  await A.recordChange('project_costs', 'c2', pm);
  st = await A.status('project_costs', 'c2');
  ok(!st.complete && st.next === 'accountant', '4a amount change restarts approvals');
  ok((await A.checkUpdate('project_costs', { id: 'c2', amount: 100, paid: 0 }, { amount: 100 })).material === false, '4b same amount is not a change');
  ok((await A.checkUpdate('project_costs', { id: 'c2', amount: 100, paid: 0 }, { amount: 250 })).material === true, '4c different amount is a change');

  // 5. Return: note required, steps restart, record stays in the queue.
  reset(); rec.p1 = { id: 'p1', status: 'pending', amount: 50, invoice: null };
  await A.submit('payments', 'p1', acct);
  await A.decide('payments', 'p1', sup, 'reject', 'Wrong invoice');
  st = await A.status('payments', 'p1');
  ok(st.returned && st.submitted && st.next === 'accountant' && !st.complete, '5a returned record stays submitted and restarts');
  ok(A.blockedMessage('payments', st) !== null, '5b returned record is still blocked');
  r = await A.decide('payments', 'p1', sup, 'approve');
  ok(r.ok && r.status.next === 'super_admin', '5c super step can be done after return; accountant step still pending in chain order');

  // 6. Payment: pending is forced on create; cannot jump to completed.
  const body = { status: 'completed' }; A.prepareCreate('payments', body);
  ok(body.status === 'pending', '6a new payment cannot be created as completed');
  gate = await A.checkUpdate('payments', { id: 'p2', status: 'pending' }, { status: 'completed' });
  ok(gate.problem && /Super Administrator/.test(gate.problem), '6b payment cannot be completed by an update');

  // 7. Project cost paid only after approvals.
  gate = await A.checkUpdate('project_costs', { id: 'c3', approved: 0, paid: 0 }, { paid: 1 });
  ok(gate.problem && /approvals are complete/.test(gate.problem), '7a cannot mark cost paid before approval');
  gate = await A.checkUpdate('project_costs', { id: 'c3', approved: 0, paid: 0 }, { approved: 1 });
  ok(gate.problem && /Approvals page/.test(gate.problem), '7b approval toggle through the form is refused');
  gate = await A.checkUpdate('project_costs', { id: 'c3', approved: 0, paid: 0 }, { approved: 0, description: 'x' });
  ok(!gate.problem, '7c form save with unchanged approved is allowed');

  // 8. Sent invoice cannot change its money.
  gate = await A.checkUpdate('invoices', { id: 'i9', status: 'sent', total: 10 }, { total: 20 });
  ok(gate.problem && /already been sent/.test(gate.problem), '8a sent invoice total cannot change');

  // 9. Evaluate: legacy backfilled rows count as approved.
  const legacy = [
    { event: 'submitted', step: '', actor: null, actor_name: 'Before approvals', created: 'a' },
    { event: 'approved', step: 'accountant', actor_name: 'Before approvals', created: 'b' },
    { event: 'approved', step: 'super_admin', actor_name: 'Before approvals', created: 'c' },
  ];
  ok(A.evaluate(legacy).complete, '9a legacy approved record counts as complete');

  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
