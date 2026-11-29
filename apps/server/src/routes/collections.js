const express = require('express');
const multer = require('multer');
const pool = require('./../db');
const { collections, COST_VIEW } = require('../collections');
const { parseFilter } = require('../filterParser');
const { genId } = require('../idGen');
const { requireAuth, bcrypt, MIN_PASSWORD_LENGTH } = require('../auth');
const { randomPassword, TEMP_HOURS } = require('../staffAccess');
const { writeAuditEntry, summarizeChanges } = require('../audit');
const { storeFile } = require('../files');
const { ensureQuoteForInvoice, syncQuoteFromInvoice, removeQuoteForInvoice } = require('../invoiceQuote');
const { markOverdueInvoices, nextNumber } = require('../jobs');
const { notifyUsers, notifyClient, notifyRoles } = require('../notify');
const clientScope = require('../clientScope');
const staffScope = require('../staffScope');
const { linkDocumentClient } = require('../clientAuto');
const { syncProjectValue, hasInvoices } = require('../projectValue');

// People newly put on a project (technicians on site or lead) get an alert.
function teamOf(p) {
  let list = p?.assigned_technicians;
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch (_) { list = []; } }
  return [...(Array.isArray(list) ? list : []), p?.lead_technician].filter(Boolean);
}
// A lead becomes an Active client once they accept a quotation or get a project.
// (Inactive/suspended clients are left as they are — someone set that on purpose.)
async function activateLead(clientId) {
  if (!clientId) return;
  try { await pool.query("UPDATE clients SET status = 'active' WHERE id = ? AND status = 'lead'", [clientId]); } catch (_) { /* never block the save */ }
}

// Tell the client (in their app) when their request moves on.
const REQ_WORDS = { reviewing: 'is being reviewed', scheduled: 'is scheduled', in_progress: 'is in progress — our team is on it', completed: 'is complete', closed: 'is closed' };
async function tellClientAboutRequest(before, after) {
  if (!after?.client) return;
  const statusChanged = before.request_status !== after.request_status;
  const planChanged = before.scheduled_for !== after.scheduled_for || before.technician_name !== after.technician_name;
  if (!statusChanged && !planChanged) return;
  const what = after.service_type || 'request';
  let msg = statusChanged && REQ_WORDS[after.request_status] ? `Your ${what} ${REQ_WORDS[after.request_status]}` : `Update on your ${what}`;
  if (after.scheduled_for && ['scheduled', 'in_progress'].includes(after.request_status)) {
    const d = new Date(`${after.scheduled_for}T00:00:00`);
    msg += ` — visit on ${Number.isNaN(d.getTime()) ? after.scheduled_for : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`;
  }
  if (after.technician_name && ['scheduled', 'in_progress'].includes(after.request_status)) msg += `, technician: ${after.technician_name}`;
  msg += '.';
  if (after.request_status === 'completed') msg += ' Please rate the service in your app.';
  if (after.client_note && after.client_note !== before.client_note) msg += ` Note: ${after.client_note.slice(0, 150)}`;
  await notifyClient(after.client, 'request', msg, '/portal/requests');
}

async function alertNewTeam(before, after, actor) {
  const old = new Set(teamOf(before));
  const added = teamOf(after).filter((id) => !old.has(id) && id !== actor?.id);
  if (added.length) await notifyUsers(added, 'project', `You have been assigned to the project “${after.title}”. Open Projects to see it.`);
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const { announceOpenProject } = require('./projectOffers');
const { announceApplicationStatus } = require('./applicationEmails');
const { spendForPayment, rewardForPayment, CREDIT_METHOD } = require('../referrals');
const { commissionsHook } = require('../commissions');
const { syncInvoicePayments } = require('../invoicePayments');
const { sendReceiptIfFullyPaid } = require('../receipts');

const router = express.Router();

const JSON_FIELDS = new Set(['categories', 'services', 'items', 'tasks', 'assigned_technicians', 'attachments', 'photos', 'skills', 'costing', 'labour_rates', 'exchange_rates', 'solar_kit']);

function deserializeRow(row) {
  if (!row) return row;
  const out = { ...row };
  for (const key of Object.keys(out)) {
    if (JSON_FIELDS.has(key) && typeof out[key] === 'string') {
      try { out[key] = JSON.parse(out[key]); } catch (_) { /* leave as-is */ }
    }
    if (typeof out[key] === 'boolean') out[key] = out[key]; // already fine
  }
  return out;
}

function serializeValue(field, value) {
  if (JSON_FIELDS.has(field) && value !== undefined && value !== null && typeof value !== 'string') {
    return JSON.stringify(value);
  }
  return value;
}

// Fields that must never leave the server, keyed by collection. Kept
// separate from `deserializeRow` (which is also used internally for RBAC
// rule checks and audit diffing, where the full row is legitimately
// needed) so this only strips things right before they go out over HTTP.
const SENSITIVE_FIELDS = {
  users: ['password_hash', 'reset_token_hash', 'reset_token_expires', 'tokens_valid_after', 'portal_token_hash'],
};

// Internal costing (buying prices, job budgets) — only for staff allowed to
// see profit. Everyone else (technicians, HR) gets the record without it.
const COST_FIELDS = { quotations: ['costing'], invoices: ['costing'], projects: ['cost_budget'], catalog_items: ['buying_price', 'supplier'], company_settings: ['vendor_markup', 'solar_kit'] };
// Per-line internal fields the client must never see: buying price and where it came from.
const ITEM_COST_KEYS = ['cost', 'vendor_item', 'cost_source'];

function stripCosts(collectionName, record) {
  const out = { ...record };
  (COST_FIELDS[collectionName] || []).forEach((f) => delete out[f]);
  if (Array.isArray(out.items) && (collectionName === 'quotations' || collectionName === 'invoices')) {
    out.items = out.items.map((it) => {
      if (!it || typeof it !== 'object') return it;
      const copy = { ...it };
      ITEM_COST_KEYS.forEach((k) => delete copy[k]);
      return copy;
    });
  }
  return out;
}

// Record as sent back after a write: field workers get the same cut-down view they read.
function publicFor(req, name, record) {
  const pub = toPublic(name, record, req.user);
  return staffScope.isField(req.user) ? staffScope.cleanForField(name, pub, { user: req.user }) : pub;
}

function toPublic(collectionName, record, user) {
  if (!record) return record;
  let out = record;
  const strip = SENSITIVE_FIELDS[collectionName];
  if (strip) {
    out = { ...out };
    strip.forEach((f) => delete out[f]);
  }
  if (!COST_VIEW(user)) {
    out = stripCosts(collectionName, out);
    if (out.expand) {
      out.expand = Object.fromEntries(Object.entries(out.expand).map(([k, v]) => {
        const rel = collections[collectionName]?.relations?.[k];
        return [k, rel ? stripCosts(rel, v) : v];
      }));
    }
  }
  return out;
}

// A user who can't see costs must not overwrite them either.
function dropCostInput(collectionName, body, user, before) {
  if (COST_VIEW(user)) return;
  (COST_FIELDS[collectionName] || []).forEach((f) => delete body[f]);
  if (Array.isArray(body.items) && before && Array.isArray(before.items)) {
    body.items = body.items.map((it, i) => (it && typeof it === 'object' && before.items[i] && before.items[i].cost !== undefined ? { ...it, cost: before.items[i].cost } : it));
  }
}

// Until a new staff member has completed their profile, they can only reach
// their own profile (and the few things the app shell needs).
const OPEN_BEFORE_PROFILE = new Set(['staff_profiles', 'staff_documents', 'company_settings', 'notifications', 'activity_logs']);
const LEAD_PROJECT_FIELDS = ['tasks', 'progress', 'status', 'completed_date', 'notes'];
const PM_ROLES = ['super_admin', 'admin', 'project_manager'];

// Someone working on this project on site: in its crew list, its lead
// technician, or engaged on it through HR (Engagements) with an ERP login.
async function onProjectTeam(user, project) {
  if (!user || !project) return false;
  if (teamOf(project).includes(user.id)) return true;
  try {
    const [rows] = await pool.query("SELECT a.id FROM project_assignments a JOIN contractors c ON c.id = a.contractor WHERE a.project = ? AND c.user = ? AND a.status NOT IN ('cancelled','declined') LIMIT 1", [project.id, user.id]);
    return Boolean(rows[0]);
  } catch (_) { return false; }
}

// A crew member may only tick tasks done / not done (not add, rename or delete
// them). Progress is worked out here from the ticks.
function siteTaskUpdate(before, body, user) {
  const old = Array.isArray(before.tasks) ? before.tasks : [];
  const sent = new Map((Array.isArray(body.tasks) ? body.tasks : []).map((t) => [t && t.id, t]));
  const stamp = new Date().toISOString();
  const tasks = old.map((t) => {
    const n = sent.get(t.id);
    if (!n || Boolean(n.done) === Boolean(t.done)) return t;
    return n.done ? { ...t, done: true, done_at: stamp, done_by: user.name || user.email || '' } : { ...t, done: false, done_at: null, done_by: '' };
  });
  const done = tasks.filter((t) => t.done).length;
  return { tasks, progress: tasks.length ? Math.round((done / tasks.length) * 100) : Number(before.progress) || 0 };
}

// A contractor who also has an ERP login is put on the project's
// "Technicians on site" automatically when engaged (and alerted).
async function putContractorOnSite(assignment, actor) {
  try {
    if (!assignment?.project || !assignment.contractor || ['cancelled', 'declined'].includes(assignment.status)) return;
    const [c] = await pool.query('SELECT user FROM contractors WHERE id = ?', [assignment.contractor]);
    const uid = c[0]?.user;
    if (!uid) return;
    const [pr] = await pool.query('SELECT * FROM projects WHERE id = ?', [assignment.project]);
    if (!pr[0]) return;
    const team = teamOf({ assigned_technicians: pr[0].assigned_technicians });
    if (team.includes(uid) || pr[0].lead_technician === uid) return;
    await pool.query('UPDATE projects SET assigned_technicians = ? WHERE id = ?', [JSON.stringify([...team, uid]), assignment.project]);
    await notifyUsers([uid], 'project', `You have been assigned to the project “${pr[0].title}”. Open Projects to see it.`);
  } catch (err) { console.error('on-site update failed:', err.message); }
}

// Tell the client about newly shared photos, at most once every 2 hours per project.
async function alertClientPhotos(photo) {
  try {
    const [pr] = await pool.query('SELECT id, title, client FROM projects WHERE id = ?', [photo.project]);
    if (!pr[0]?.client) return;
    const link = `/portal/projects/${pr[0].id}`;
    const [recent] = await pool.query("SELECT COUNT(*) AS n FROM notifications WHERE link = ? AND type = 'photos' AND created > (NOW() - INTERVAL 2 HOUR)", [link]);
    if (recent[0].n) return;
    await notifyClient(pr[0].client, 'photos', `New progress photos on “${pr[0].title}”.`, link);
  } catch (err) { console.error('photo alert failed:', err.message); }
}

function needsProfile(user) {
  return Boolean(user) && !['super_admin', 'client', 'vendor'].includes(user.role) && Number(user.profile_completed) !== 1;
}

function collectionMiddleware(req, res, next) {
  const def = collections[req.params.name];
  if (!def) return res.status(404).json({ message: 'Unknown collection.' });
  // Vendor logins only use /api/vendor (their own items); nothing here.
  if (req.user?.role === 'vendor') return res.status(403).json({ message: 'Not available in the vendor portal.' });
  if (req.user?.role === 'client') {
    const allowedWrite = (clientScope.WRITABLE[req.params.name] || []).includes(req.method);
    if (req.method === 'GET' ? !clientScope.READABLE.has(req.params.name) : !allowedWrite) {
      return res.status(403).json({ message: 'Not available in the client portal.' });
    }
  }
  if (needsProfile(req.user) && !OPEN_BEFORE_PROFILE.has(req.params.name)) {
    return res.status(403).json({ message: 'Please complete your profile first.', code: 'PROFILE_REQUIRED' });
  }
  req.collectionName = req.params.name;
  req.collectionDef = def;
  next();
}

async function expandRecord(def, record, expandParam) {
  if (!expandParam || !record) return record;
  const fields = expandParam.split(',').map((f) => f.trim()).filter(Boolean);
  const expand = {};
  for (const field of fields) {
    const relatedCollection = def.relations?.[field];
    if (!relatedCollection || !record[field]) continue;
    const relatedDef = collections[relatedCollection];
    if (!relatedDef) continue;
    const [rows] = await pool.query(`SELECT * FROM \`${relatedDef.table}\` WHERE id = ?`, [record[field]]);
    if (rows[0]) expand[field] = toPublic(relatedCollection, deserializeRow(rows[0]), { role: 'super_admin' });
  }
  if (Object.keys(expand).length) record.expand = expand;
  return record;
}

// Extracts a plain field->value body from either a JSON request or a
// multipart/form-data request (multer populates req.body with string
// fields and req.files with uploads). Multipart values also come through
// as strings, so JSON-typed columns need re-parsing there too.
function extractBody(req, def) {
  const body = { ...req.body };
  for (const key of Object.keys(body)) {
    if (JSON_FIELDS.has(key) && typeof body[key] === 'string') {
      try { body[key] = JSON.parse(body[key]); } catch (_) { /* leave as string, will fail validation downstream if wrong */ }
    }
    if (body[key] === 'true') body[key] = true;
    if (body[key] === 'false') body[key] = false;
  }
  return body;
}

// Links typed into the ERP are shown as clickable links, so only plain web
// addresses are accepted (a "javascript:" link could run code in a
// colleague's browser when clicked).
function validateBody(body) {
  if (body.website !== undefined && body.website !== null && body.website !== '') {
    const site = String(body.website).trim();
    if (!/^https?:\/\/[^\s<>"']+$/i.test(site)) {
      return 'Website must be a web address starting with http:// or https://';
    }
    body.website = site;
  }
  return null;
}

// GET /api/collections/:name/records
router.get('/:name/records', collectionMiddleware, requireAuth, async (req, res) => {
  const def = req.collectionDef;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const perPage = Math.min(500, Math.max(1, parseInt(req.query.perPage, 10) || 30));

  try {
    if (req.collectionName === 'invoices') await markOverdueInvoices();
    let whereSql = '1=1';
    let params = [];
    if (req.query.filter) {
      const parsed = parseFilter(req.query.filter, def.fields);
      whereSql = parsed.sql;
      params = parsed.params;
    }

    let sortSql = '';
    if (req.query.sort) {
      const parts = req.query.sort.split(',').map((s) => s.trim()).filter(Boolean);
      const clauses = parts.map((s) => {
        const desc = s.startsWith('-');
        const field = desc ? s.slice(1) : s;
        if (!def.fields.includes(field)) throw new Error(`Cannot sort by unknown field: ${field}`);
        return `\`${field}\` ${desc ? 'DESC' : 'ASC'}`;
      });
      if (clauses.length) sortSql = `ORDER BY ${clauses.join(', ')}`;
    } else {
      sortSql = 'ORDER BY created DESC';
    }

    const [countRows] = await pool.query(`SELECT COUNT(*) as total FROM \`${def.table}\` WHERE ${whereSql}`, params);
    const totalItems = countRows[0].total;

    const isFullList = req.query.__fullList === '1';
    const limitSql = isFullList ? '' : `LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`;
    const [rows] = await pool.query(`SELECT * FROM \`${def.table}\` WHERE ${whereSql} ${sortSql} ${limitSql}`, params);

    let items;
    // Field workers see only what is scoped to them (their projects, sites and photos).
    const fieldScoped = staffScope.isField(req.user) && staffScope.SCOPED.has(req.collectionName);
    const fieldCtx = fieldScoped ? await staffScope.fieldContext(req.user) : null;
    if (req.user.role === 'client') {
      const ctx = await clientScope.clientContext(req.user);
      items = rows.map(deserializeRow).filter((record) => clientScope.visible(req.collectionName, record, req.user, ctx));
    } else if (fieldScoped) {
      items = rows.map(deserializeRow).filter((record) => staffScope.visibleToField(req.collectionName, record, fieldCtx));
    } else {
      items = rows.map(deserializeRow).filter((record) => def.rules.list(req.user, record));
    }

    if (req.query.expand) {
      items = await Promise.all(items.map((item) => expandRecord(def, item, req.query.expand)));
    }

    res.json({
      items: items.map((item) => {
        const pub = toPublic(req.collectionName, item, req.user);
        if (req.user.role === 'client') return clientScope.clean(req.collectionName, pub);
        if (staffScope.isField(req.user)) return staffScope.cleanForField(req.collectionName, pub, { user: req.user });
        return pub;
      }),
      page,
      perPage,
      totalItems: items.length === rows.length ? totalItems : items.length,
      totalPages: Math.max(1, Math.ceil(totalItems / perPage)),
    });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// GET /api/collections/:name/records/:id
router.get('/:name/records/:id', collectionMiddleware, requireAuth, async (req, res) => {
  const def = req.collectionDef;
  try {
    const [rows] = await pool.query(`SELECT * FROM \`${def.table}\` WHERE id = ?`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Not found.' });
    let record = deserializeRow(rows[0]);
    if (req.user.role === 'client') {
      const ctx = await clientScope.clientContext(req.user);
      if (!clientScope.visible(req.collectionName, record, req.user, ctx)) return res.status(404).json({ message: 'Not found.' });
      if (req.query.expand) record = await expandRecord(def, record, req.query.expand);
      return res.json(clientScope.clean(req.collectionName, toPublic(req.collectionName, record, req.user)));
    }
    if (staffScope.isField(req.user) && staffScope.SCOPED.has(req.collectionName)) {
      const fieldCtx = await staffScope.fieldContext(req.user);
      if (!staffScope.visibleToField(req.collectionName, record, fieldCtx)) return res.status(404).json({ message: 'Not found.' });
      if (req.query.expand) record = await expandRecord(def, record, req.query.expand);
      return res.json(staffScope.cleanForField(req.collectionName, toPublic(req.collectionName, record, req.user), { user: req.user }));
    }
    if (!def.rules.view(req.user, record)) return res.status(404).json({ message: 'Not found.' });
    if (req.query.expand) record = await expandRecord(def, record, req.query.expand);
    if (staffScope.isField(req.user)) return res.json(staffScope.cleanForField(req.collectionName, toPublic(req.collectionName, record, req.user), { user: req.user }));
    res.json(toPublic(req.collectionName, record, req.user));
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// True when a project row has nobody assigned yet (assigned_technicians is stored as JSON text).
function teamIsEmpty(p) {
  let team = p.assigned_technicians;
  if (typeof team === 'string') { try { team = JSON.parse(team); } catch (_) { team = []; } }
  return !(Array.isArray(team) && team.length) && !p.lead_technician;
}

// POST /api/collections/:name/records
router.post('/:name/records', collectionMiddleware, requireAuth, upload.any(), async (req, res) => {
  const def = req.collectionDef;
  if (!def.rules.create(req.user)) return res.status(403).json({ message: 'Not allowed to create records in this collection.' });

  try {
    const body = extractBody(req, def);
    dropCostInput(req.collectionName, body, req.user, null);
    // Records owned by a person (staff profiles): staff can only create their own.
    if (def.ownerField && !def.ownerAdmin(req.user)) body[def.ownerField] = req.user.id;
    if (req.collectionName === 'catalog_items') body.updated_by_name = req.user.name || req.user.email || '';
    if (req.collectionName === 'vendor_items') { delete body.previous_price; delete body.price_changed_at; body.updated_by_name = `${req.user.name || req.user.email || ''} (RUNHTec)`; }
    if (req.collectionName === 'client_messages') {
      Object.assign(body, { sender: req.user.id, sender_name: req.user.name || req.user.email || 'RUNHTec', sender_role: 'staff', read_by_staff: 1, read_by_client: 0 });
      if (!body.kind) body.kind = 'message';
    }
    // Never reuse a quotation / invoice number. Orvio documents take the ORV- series.
    const orvio = body.business === 'orvio';
    for (const [coll, col, prefix, orvioPrefix] of [['quotations', 'number', 'Q', 'ORV-Q'], ['invoices', 'invoice_number', 'INV', 'ORV-INV'], ['projects', 'code', 'PRJ', null]]) {
      if (req.collectionName !== coll) continue;
      const useOrvio = Boolean(orvio && orvioPrefix);
      const wanted = String(body[col] || '').trim();
      // A number from the other business's series (the form was switched) is replaced.
      const otherSeries = orvioPrefix ? (useOrvio ? !wanted.startsWith(`${orvioPrefix}-`) : wanted.startsWith('ORV-')) : false;
      const [dup] = wanted ? await pool.query(`SELECT id FROM \`${coll}\` WHERE \`${col}\` = ?`, [wanted]) : [[{}]];
      if (!wanted || dup.length || otherSeries) body[col] = await nextNumber(coll, col, useOrvio ? orvioPrefix : prefix);
    }
    if (req.collectionName === 'project_photos') {
      // Sharing with the client is decided by the office, not on site.
      if (['technician', 'lead_technician'].includes(req.user.role)) body.shared = 0;
      body.uploaded_by = req.user.id;
      body.uploaded_by_name = req.user.name || req.user.email || '';
      if (['technician', 'lead_technician'].includes(req.user.role)) {
        const [pr] = await pool.query('SELECT assigned_technicians, lead_technician FROM projects WHERE id = ?', [body.project || '']);
        let team = [];
        const raw = pr[0]?.assigned_technicians;
        try { team = Array.isArray(raw) ? raw : (JSON.parse(raw || '[]') || []); } catch (_) { team = []; }
        if (!pr[0] || !(team.includes(req.user.id) || pr[0].lead_technician === req.user.id)) {
          return res.status(403).json({ message: 'You can only add photos to projects you are assigned to.' });
        }
      }
    }
    if (req.collectionName === 'project_costs') {
      body.recorded_by = req.user.id;
      // Nobody approves their own entry: approval is set only by the accountant or admin.
      body.approved = 0;
      body.approved_by_name = '';
      if (req.user.role === 'lead_technician') {
        const [pr] = await pool.query('SELECT lead_technician FROM projects WHERE id = ?', [body.project || '']);
        if (!pr[0] || pr[0].lead_technician !== req.user.id) return res.status(403).json({ message: 'You can only log work on projects you lead.' });
        delete body.paid; // paying people is for the office
      }
    }
    const invalid = validateBody(body);
    if (invalid) return res.status(400).json({ message: invalid });
    const id = genId();
    const columns = ['id'];
    const values = [id];
    let issuedPassword = null;

    if (req.collectionName === 'users' && body.role === 'super_admin') {
      return res.status(400).json({ message: 'There is only one Super Administrator. Give this person the Administrator role instead.' });
    }
    if (req.collectionName === 'users') {
      // Users go through a dedicated path: the server generates the temporary
      // password, stores only its hash, and returns it once. Any typed password is ignored.
      const { password, passwordConfirm, ...rest } = body;
      const email = String(rest.email || '').trim().toLowerCase();
      const [existing] = await pool.query('SELECT id FROM users WHERE LOWER(email) = ?', [email]);
      if (existing[0]) {
        return res.status(400).json({ message: 'An account with this email already exists. Open it in the Users list and press "Reset password" to create a new temporary password.' });
      }
      issuedPassword = randomPassword();
      columns.push('password_hash', 'temp_password_expires');
      values.push(await bcrypt.hash(issuedPassword, 10), new Date(Date.now() + TEMP_HOURS * 3600 * 1000));
      for (const field of def.fields) {
        if (field === 'id') continue;
        if (rest[field] !== undefined) {
          columns.push(field);
          values.push(serializeValue(field, rest[field]));
        }
      }
    } else {
      for (const field of def.fields) {
        if (field === 'id' || field === 'created' || field === 'updated') continue;
        if (body[field] !== undefined) {
          columns.push(field);
          values.push(serializeValue(field, body[field]));
        }
      }
      if (def.fileFields) {
        for (const field of def.fileFields) {
          const uploaded = (req.files || []).find((f) => f.fieldname === field);
          if (uploaded) {
            const fileId = await storeFile(uploaded);
            columns.push(field);
            values.push(fileId);
          }
        }
      }
    }

    // Contractors get a readable code (CTR-0001…) when none is given.
    if (req.collectionName === 'contractors' && !columns.includes('code')) {
      const [codeRows] = await pool.query("SELECT code FROM contractors WHERE code LIKE 'CTR-%'");
      const max = codeRows.reduce((m, r) => Math.max(m, parseInt(String(r.code).slice(4), 10) || 0), 0);
      columns.push('code');
      values.push(`CTR-${String(max + 1).padStart(4, '0')}`);
    }

    const placeholders = columns.map(() => '?').join(', ');
    await pool.query(`INSERT INTO \`${def.table}\` (${columns.map((c) => `\`${c}\``).join(', ')}) VALUES (${placeholders})`, values);

    let [rows] = await pool.query(`SELECT * FROM \`${def.table}\` WHERE id = ?`, [id]);
    // A client typed on a quotation/invoice (not picked from the CRM) is added to the CRM.
    if (['quotations', 'invoices'].includes(req.collectionName) && !rows[0].client && await linkDocumentClient(def.table, rows[0])) {
      [rows] = await pool.query(`SELECT * FROM \`${def.table}\` WHERE id = ?`, [id]);
    }
    // A new invoice without a quotation also gets one, so it shows on the Quotations page.
    if (req.collectionName === 'invoices' && !rows[0].quotation) {
      await ensureQuoteForInvoice(rows[0]);
      [rows] = await pool.query('SELECT * FROM invoices WHERE id = ?', [id]);
    }
    if (req.collectionName === 'invoices') await syncProjectValue(rows[0].project);
    if (req.collectionName === 'projects') { await alertNewTeam(null, rows[0], req.user); await activateLead(rows[0].client); }
    // A new job with no team yet is posted for offers straight away, so matching workers hear about it.
    if (req.collectionName === 'projects' && !Number(rows[0].offers_open) && !['done', 'cancelled'].includes(rows[0].status) && teamIsEmpty(rows[0])) {
      await pool.query('UPDATE projects SET offers_open = 1 WHERE id = ?', [rows[0].id]);
      rows[0].offers_open = 1;
    }
    if (req.collectionName === 'projects' && Number(rows[0].offers_open)) await announceOpenProject(rows[0]).catch(() => {});
    await commissionsHook(req.collectionName, rows[0]).catch((e) => console.error('commission refresh failed:', e.message));
    if (req.collectionName === 'payments' && rows[0].status === 'completed') {
      if (rows[0].method === CREDIT_METHOD) {
        const problem = await spendForPayment(rows[0]);
        if (problem) { await pool.query('DELETE FROM payments WHERE id = ?', [id]); return res.status(400).json({ message: problem }); }
      } else {
        await rewardForPayment(rows[0]).catch((e) => console.error('referral reward failed:', e.message));
      }
    }
    if (req.collectionName === 'payments') await syncInvoicePayments(rows[0].invoice).catch((e) => console.error('invoice status sync failed:', e.message));
    if (req.collectionName === 'quotations' && rows[0].status === 'accepted') await activateLead(rows[0].client);
    if (req.collectionName === 'project_photos' && Number(rows[0].shared)) await alertClientPhotos(rows[0]);
    if (req.collectionName === 'client_messages') await notifyClient(rows[0].client, 'message', `New message from ${rows[0].sender_name}: ${String(rows[0].body).slice(0, 120)}`, '/portal/messages');
    if (req.collectionName === 'invoices' && rows[0].status === 'sent') await notifyClient(rows[0].client, 'invoice', `New invoice ${rows[0].invoice_number} is available in your portal.`, '/portal');
    if (req.collectionName === 'project_assignments') await putContractorOnSite(rows[0], req.user);
    const record = deserializeRow(rows[0]);
    await writeAuditEntry({ actor: req.user, action: 'Created', collectionName: req.collectionName, record });
    const out = publicFor(req, req.collectionName, record);
    if (issuedPassword) out.generated_password = issuedPassword;
    res.status(200).json(out);
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.status(400).json({ message: 'A record with that unique value already exists.' });
    res.status(400).json({ message: err.message });
  }
});

// PATCH /api/collections/:name/records/:id
router.patch('/:name/records/:id', collectionMiddleware, requireAuth, upload.any(), async (req, res) => {
  const def = req.collectionDef;
  try {
    const [existingRows] = await pool.query(`SELECT * FROM \`${def.table}\` WHERE id = ?`, [req.params.id]);
    if (!existingRows[0]) return res.status(404).json({ message: 'Not found.' });
    const before = deserializeRow(existingRows[0]);

    // Technicians: on a project they work on, they may tick its tasks (and nothing else).
    const techOnProject = req.collectionName === 'projects' && ['technician', 'lead_technician'].includes(req.user.role) && before.lead_technician !== req.user.id;
    if (techOnProject) {
      if (!(await onProjectTeam(req.user, before))) return res.status(403).json({ message: 'Only the people working on this project can tick its tasks. Ask the project manager to add you to the project team.' });
    } else if (!def.rules.update(req.user, before)) return res.status(403).json({ message: 'Not allowed to update this record.' });
    if (req.user.role === 'client' && !(req.collectionName === 'notifications' && before.user === req.user.id)) return res.status(403).json({ message: 'Not allowed.' });

    let body = extractBody(req, def);
    if (techOnProject) body = body.tasks !== undefined ? siteTaskUpdate(before, body, req.user) : {};
    dropCostInput(req.collectionName, body, req.user, before);
    if (req.collectionName === 'users' && body.role === 'super_admin' && before.role !== 'super_admin') {
      return res.status(400).json({ message: 'There is only one Super Administrator. Give this person the Administrator role instead.' });
    }
    if (def.ownerField && !def.ownerAdmin(req.user)) delete body[def.ownerField];
    if (req.collectionName === 'catalog_items') body.updated_by_name = req.user.name || req.user.email || '';
    if (req.collectionName === 'vendor_items') {
      delete body.previous_price; delete body.price_changed_at;
      body.updated_by_name = `${req.user.name || req.user.email || ''} (RUNHTec)`;
      if (body.price !== undefined && Number(body.price) !== Number(before.price)) Object.assign(body, { previous_price: before.price, price_changed_at: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    }
    if (req.collectionName === 'project_photos') {
      delete body.project; delete body.uploaded_by; delete body.uploaded_by_name;
      if (['technician', 'lead_technician'].includes(req.user.role)) delete body.shared;
    }
    if (req.user.role === 'lead_technician') {
      // A lead technician may only move a project forward on site, not change its money or client.
      if (req.collectionName === 'projects' && !PM_ROLES.includes(req.user.role)) {
        for (const k of Object.keys(body)) if (!LEAD_PROJECT_FIELDS.includes(k)) delete body[k];
      }
      if (req.collectionName === 'project_costs') { delete body.project; delete body.recorded_by; delete body.paid; }
    }
    if (req.collectionName === 'projects' && 'value' in body && Number(body.value) !== Number(before.value) && await hasInvoices(req.params.id)) {
      return res.status(400).json({ message: 'This project is invoiced, so its value comes from the invoices. Change the invoice instead.' });
    }
    if (req.collectionName === 'project_costs') {
      const approver = ['super_admin', 'admin', 'accountant'].includes(req.user.role);
      if ('approved' in body) {
        if (approver) body.approved_by_name = body.approved && Number(body.approved) ? (req.user.name || req.user.email || '') : '';
        else { delete body.approved; delete body.approved_by_name; }
      }
      // Changing the amount after approval means it must be checked again.
      if (!approver || !('approved' in body)) {
        if (before && 'amount' in body && Number(body.amount) !== Number(before.amount)) { body.approved = 0; body.approved_by_name = ''; }
      }
    }
    const invalid = validateBody(body);
    if (invalid) return res.status(400).json({ message: invalid });
    const setClauses = [];
    const values = [];

    let issuedPassword = null;
    if (req.collectionName === 'users' && body.generate_password) {
      // The server generates a new temporary password (72 hours) and returns it once.
      // It signs that user out of every existing session.
      issuedPassword = randomPassword();
      setClauses.push('password_hash = ?', 'temp_password_expires = ?', 'tokens_valid_after = UTC_TIMESTAMP()');
      values.push(await bcrypt.hash(issuedPassword, 10), new Date(Date.now() + TEMP_HOURS * 3600 * 1000));
    }

    for (const field of def.fields) {
      if (['id', 'created', 'updated'].includes(field)) continue;
      if (field === 'password') continue;
      if (body[field] !== undefined) {
        setClauses.push(`\`${field}\` = ?`);
        values.push(serializeValue(field, body[field]));
      }
    }

    if (def.fileFields) {
      for (const field of def.fileFields) {
        const uploaded = (req.files || []).find((f) => f.fieldname === field);
        if (uploaded) {
          const fileId = await storeFile(uploaded);
          setClauses.push(`\`${field}\` = ?`);
          values.push(fileId);
        } else if (body[field] === '') {
          // Explicit removal, matching the frontend's "remove" flow which
          // sends an empty string for the field to clear it.
          setClauses.push(`\`${field}\` = NULL`);
        }
      }
    }

    if (setClauses.length === 0) {
      return res.json(toPublic(req.collectionName, before, req.user));
    }

    values.push(req.params.id);
    await pool.query(`UPDATE \`${def.table}\` SET ${setClauses.join(', ')} WHERE id = ?`, values);

    let [rows] = await pool.query(`SELECT * FROM \`${def.table}\` WHERE id = ?`, [req.params.id]);
    if (['quotations', 'invoices'].includes(req.collectionName) && !rows[0].client && await linkDocumentClient(def.table, rows[0])) {
      [rows] = await pool.query(`SELECT * FROM \`${def.table}\` WHERE id = ?`, [req.params.id]);
    }
    if (req.collectionName === 'payments') await rewardForPayment(rows[0]).catch((e) => console.error('referral reward failed:', e.message));
    await commissionsHook(req.collectionName, rows[0]).catch((e) => console.error('commission refresh failed:', e.message));
    if (req.collectionName === 'invoices') {
      await syncQuoteFromInvoice(rows[0]);
      await syncProjectValue(rows[0].project);
      if (before.project && before.project !== rows[0].project) await syncProjectValue(before.project);
    }
    if (req.collectionName === 'payments') {
      await syncInvoicePayments(rows[0].invoice).catch((e) => console.error('invoice status sync failed:', e.message));
      if (before.invoice && before.invoice !== rows[0].invoice) await syncInvoicePayments(before.invoice).catch((e) => console.error('invoice status sync failed:', e.message));
    }
    if (req.collectionName === 'job_applications') await announceApplicationStatus(before, rows[0]);
    if (req.collectionName === 'projects') {
      await alertNewTeam(before, rows[0], req.user);
      if (!Number(before.offers_open) && Number(rows[0].offers_open)) await announceOpenProject(rows[0]).catch(() => {});
      if (before.status !== 'done' && rows[0].status === 'done') await notifyClient(rows[0].client, 'project', `“${rows[0].title}” is complete. Please review it and confirm the handover in your portal.`, `/portal/projects/${rows[0].id}`);
      // Every task ticked: tell the project manager it's ready to close and hand over.
      const allDone = (p) => { let t = p?.tasks; if (typeof t === 'string') { try { t = JSON.parse(t); } catch (_) { t = []; } } return Array.isArray(t) && t.length > 0 && t.every((x) => x && x.done); };
      if (!allDone(before) && allDone(rows[0]) && rows[0].status !== 'done') {
        const msg = `All tasks on “${rows[0].title}” are ticked done (by ${req.user.name || req.user.email}). Check the work, then mark the project Done so the client can confirm the handover.`;
        if (rows[0].project_manager && rows[0].project_manager !== req.user.id) await notifyUsers([rows[0].project_manager], 'project', msg, `/projects/${rows[0].id}`).catch(() => {});
        else if (!rows[0].project_manager) await notifyRoles(['super_admin', 'admin', 'project_manager'], 'project', msg, `/projects/${rows[0].id}`).catch(() => {});
      }
    }
    if (req.collectionName === 'quotations' && before.status !== 'accepted' && rows[0].status === 'accepted') await activateLead(rows[0].client);
    if (req.collectionName === 'rfqs') await tellClientAboutRequest(before, rows[0]).catch(() => {});
    if (req.collectionName === 'invoices' && before.status !== 'paid' && rows[0].status === 'paid') await sendReceiptIfFullyPaid(rows[0].project);
    if (req.collectionName === 'invoices' && before.status !== 'sent' && rows[0].status === 'sent') await notifyClient(rows[0].client, 'invoice', `New invoice ${rows[0].invoice_number} is available in your portal.`, '/portal');
    if (req.collectionName === 'project_photos' && !Number(before.shared) && Number(rows[0].shared)) await alertClientPhotos(rows[0]);
    if (req.collectionName === 'project_assignments') await putContractorOnSite(rows[0], req.user);
    const after = deserializeRow(rows[0]);
    const changes = summarizeChanges(def.watchedFields, before, after);
    await writeAuditEntry({ actor: req.user, action: 'Updated', collectionName: req.collectionName, record: after, changes });
    const out = publicFor(req, req.collectionName, after);
    if (issuedPassword) out.generated_password = issuedPassword;
    res.json(out);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE /api/collections/:name/records/:id
router.delete('/:name/records/:id', collectionMiddleware, requireAuth, async (req, res) => {
  const def = req.collectionDef;
  try {
    const [rows] = await pool.query(`SELECT * FROM \`${def.table}\` WHERE id = ?`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ message: 'Not found.' });
    const record = deserializeRow(rows[0]);
    if (!def.rules.delete(req.user, record)) return res.status(403).json({ message: 'Not allowed to delete this record.' });

    await pool.query(`DELETE FROM \`${def.table}\` WHERE id = ?`, [req.params.id]);
    // Its automatic quotation goes too (quotations the client actually received stay).
    if (req.collectionName === 'invoices') {
      await removeQuoteForInvoice(req.params.id);
      await syncProjectValue(record.project);
    }
    if (req.collectionName === 'payments' && record.invoice) await syncInvoicePayments(record.invoice).catch((e) => console.error('invoice status sync failed:', e.message));
    // A removed vendor takes its price list and its portal login with it.
    if (req.collectionName === 'vendors') {
      await pool.query('DELETE FROM vendor_items WHERE vendor = ?', [req.params.id]);
      await pool.query("DELETE FROM users WHERE role = 'vendor' AND vendor = ?", [req.params.id]);
    }
    await writeAuditEntry({ actor: req.user, action: 'Deleted', collectionName: req.collectionName, record });
    res.status(204).send();
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
