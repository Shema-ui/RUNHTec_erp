const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const pool = require('./db');

// Cloud MySQL services start with no application database. Create it if it
// doesn't exist yet, using the same credentials as the app.
async function ensureDatabase() {
  const name = process.env.DB_NAME;
  if (!name || !/^[A-Za-z0-9_]+$/.test(name)) return;
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: pool.sslOptions(),
  });
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\``);
  } finally {
    await conn.end();
  }
}

// Adds a column only if it is missing, so it is safe to run on every start.
async function ensureColumn(conn, table, column, definition) {
  const [rows] = await conn.query(
    'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  if (rows[0].n === 0) {
    await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    console.log(`[migrate] added ${table}.${column}`);
    return true;
  }
  return false;
}

// Widens an ENUM column only when the new value is missing, so existing
// data is untouched and the statement doesn't run on every start.
async function ensureEnumValue(conn, table, column, value, definition) {
  const [rows] = await conn.query(
    'SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  if (rows[0] && !String(rows[0].t).includes(`'${value}'`)) {
    await conn.query(`ALTER TABLE \`${table}\` MODIFY COLUMN \`${column}\` ${definition}`);
    console.log(`[migrate] widened ${table}.${column}`);
  }
}

async function runMigrations() {
  await ensureDatabase();
  const dir = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();

  const conn = await pool.getConnection();
  try {
    for (const file of files) {
      const sql = fs.readFileSync(path.join(dir, file), 'utf-8');
      // Split on semicolons that end a statement. Simple and safe here
      // because these migration files contain plain CREATE TABLE
      // statements with no semicolons inside string literals.
      const statements = sql
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const statement of statements) {
        await conn.query(statement);
      }
      console.log(`[migrate] applied ${file}`);
    }
    await ensureColumn(conn, 'users', 'tokens_valid_after', 'DATETIME NULL');
    await ensureColumn(conn, 'users', 'temp_password_expires', 'DATETIME NULL');
    await ensureColumn(conn, 'users', 'department', "VARCHAR(40) DEFAULT ''");
    // Existing accounts count as registered. New applicants are set to 0 when their account is created.
    await ensureColumn(conn, 'users', 'registration_complete', 'TINYINT(1) NOT NULL DEFAULT 1');
    await ensureEnumValue(conn, 'users', 'role', 'hr',
      "ENUM('super_admin','sales','project_manager','accountant','technician','hr') NOT NULL DEFAULT 'sales'");
    await ensureEnumValue(conn, 'users', 'role', 'lead_technician',
      "ENUM('super_admin','sales','project_manager','accountant','technician','lead_technician','hr') NOT NULL DEFAULT 'sales'");
    await ensureEnumValue(conn, 'users', 'role', 'admin',
      "ENUM('super_admin','admin','sales','project_manager','accountant','technician','lead_technician','hr') NOT NULL DEFAULT 'sales'");
    await ensureEnumValue(conn, 'users', 'role', 'client',
      "ENUM('super_admin','admin','sales','project_manager','accountant','technician','lead_technician','hr','client') NOT NULL DEFAULT 'sales'");
    await ensureEnumValue(conn, 'users', 'role', 'vendor',
      "ENUM('super_admin','admin','sales','project_manager','accountant','technician','lead_technician','hr','client','vendor') NOT NULL DEFAULT 'sales'");
    // Vendor portal: which supplier a vendor login belongs to
    await ensureColumn(conn, 'users', 'vendor', 'VARCHAR(20) DEFAULT NULL');
    // Vendors protect their link with their own password (set the first time they open it)
    await ensureColumn(conn, 'users', 'portal_password_set', 'TINYINT(1) NOT NULL DEFAULT 0');

    // Projects: full project record (manager, value, progress, priority…)
    for (const [col, def] of [
      ['description', 'TEXT'],
      ['project_manager', 'VARCHAR(20) DEFAULT NULL'],
      ['service_category', "VARCHAR(60) DEFAULT ''"],
      ['value', 'DECIMAL(14,2) DEFAULT 0'],
      ['currency', "VARCHAR(10) DEFAULT 'RWF'"],
      ['progress', 'INT DEFAULT 0'],
      ['priority', "VARCHAR(10) DEFAULT 'medium'"],
      ['completed_date', "VARCHAR(20) DEFAULT ''"],
      ['notes', 'TEXT'],
    ]) await ensureColumn(conn, 'projects', col, def);
    await ensureEnumValue(conn, 'projects', 'status', 'on_hold',
      "ENUM('planning','scheduled','in_progress','on_hold','done','cancelled') NOT NULL DEFAULT 'scheduled'");

    // Traceability: which quotation / project an invoice came from
    await ensureColumn(conn, 'invoices', 'quotation', 'VARCHAR(20) DEFAULT NULL');
    await ensureColumn(conn, 'invoices', 'project', 'VARCHAR(20) DEFAULT NULL');

    // Payments recorded against invoices
    for (const [col, def] of [
      ['invoice', 'VARCHAR(20) DEFAULT NULL'],
      ['method', "VARCHAR(30) DEFAULT ''"],
      ['paid_date', "VARCHAR(20) DEFAULT ''"],
      ['notes', "VARCHAR(1000) DEFAULT ''"],
      ['recorded_by_name', "VARCHAR(200) DEFAULT ''"],
    ]) await ensureColumn(conn, 'payments', col, def);

    // Maintenance contracts: value, period, contractor, notes
    for (const [col, def] of [
      ['contract_value', 'DECIMAL(14,2) DEFAULT 0'],
      ['currency', "VARCHAR(10) DEFAULT 'RWF'"],
      ['start_date', "VARCHAR(20) DEFAULT ''"],
      ['end_date', "VARCHAR(20) DEFAULT ''"],
      ['contractor', 'VARCHAR(20) DEFAULT NULL'],
      ['site', "VARCHAR(300) DEFAULT ''"],
      ['notes', "VARCHAR(2000) DEFAULT ''"],
    ]) await ensureColumn(conn, 'maintenance_contracts', col, def);

    // Documents can belong to a project too
    await ensureColumn(conn, 'documents', 'project', 'VARCHAR(20) DEFAULT NULL');
    await ensureColumn(conn, 'documents', 'notes', "VARCHAR(1000) DEFAULT ''");
    await ensureColumn(conn, 'documents', 'uploaded_by_name', "VARCHAR(200) DEFAULT ''");

    // Internal costing (buying prices, labour/transport estimate) — staff only
    await ensureColumn(conn, 'quotations', 'costing', 'JSON DEFAULT NULL');
    await ensureColumn(conn, 'invoices', 'costing', 'JSON DEFAULT NULL');
    await ensureColumn(conn, 'projects', 'cost_budget', 'DECIMAL(14,2) DEFAULT 0');
    // Daily wage rates per role and the default safety margin, editable in Settings
    await ensureColumn(conn, 'company_settings', 'labour_rates', 'JSON DEFAULT NULL');
    await ensureColumn(conn, 'company_settings', 'default_contingency', 'DECIMAL(5,2) DEFAULT 10');
    // Vendor prices on quotations: markup on the buying price, and exchange rates (RWF per 1 unit)
    await ensureColumn(conn, 'company_settings', 'vendor_markup', 'DECIMAL(6,2) DEFAULT 30');
    await ensureColumn(conn, 'company_settings', 'exchange_rates', 'JSON DEFAULT NULL');
    // Solar kit builder rules (sun hours, battery depth, extra lines…), editable in Settings
    await ensureColumn(conn, 'company_settings', 'solar_kit', 'JSON DEFAULT NULL');

    // Lead technician of a project (a user account), who logs the crew's days on site
    await ensureColumn(conn, 'projects', 'lead_technician', 'VARCHAR(20) DEFAULT NULL');
    // Receipt sent to the client once the project is fully paid
    await ensureColumn(conn, 'projects', 'receipt_sent_at', 'DATETIME NULL');
    await ensureColumn(conn, 'projects', 'receipt_sent_to', 'VARCHAR(255) NULL');
    await ensureColumn(conn, 'project_costs', 'recorded_by', 'VARCHAR(20) DEFAULT NULL');
    // Receipt photo or PDF, and the accountant's approval of the entry.
    await ensureColumn(conn, 'project_costs', 'receipt', 'VARCHAR(20) DEFAULT NULL');
    await ensureColumn(conn, 'project_costs', 'approved', 'TINYINT(1) DEFAULT 0');
    await ensureColumn(conn, 'project_costs', 'approved_by_name', "VARCHAR(200) DEFAULT ''");
    // Invoiced projects take their value from their invoices (see projectValue.js).
    {
      const { syncProjectValue } = require('./projectValue');
      const [linked] = await conn.query("SELECT DISTINCT project AS id FROM invoices WHERE project IS NOT NULL AND project <> ''");
      for (const r of linked) await syncProjectValue(r.id, conn);
    }

    // Client portal: which client a login belongs to, what is shared, handover sign-off
    await ensureColumn(conn, 'users', 'client', 'VARCHAR(20) DEFAULT NULL');
    // Clients open the portal with a private link (no password): only its hash is stored.
    await ensureColumn(conn, 'users', 'portal_token_hash', 'VARCHAR(64) DEFAULT NULL');
    await ensureColumn(conn, 'users', 'portal_link_at', 'DATETIME NULL');
    await ensureColumn(conn, 'users', 'portal_last_used', 'DATETIME NULL');
    await ensureColumn(conn, 'project_photos', 'shared', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ensureColumn(conn, 'documents', 'share_with_client', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ensureColumn(conn, 'projects', 'handover_confirmed_at', 'DATETIME NULL');
    await ensureColumn(conn, 'projects', 'handover_confirmed_by', "VARCHAR(200) DEFAULT ''");
    await ensureColumn(conn, 'projects', 'handover_note', "VARCHAR(1000) DEFAULT ''");
    // Unique reference per project (PRJ-2026-0001), used on expenses and reports.
    await ensureColumn(conn, 'projects', 'code', "VARCHAR(40) DEFAULT ''");
    {
      const [missing] = await conn.query("SELECT id, created FROM projects WHERE code IS NULL OR code = '' ORDER BY created, id");
      const next = {};
      const [taken] = await conn.query("SELECT code FROM projects WHERE code LIKE 'PRJ-%'");
      for (const r of taken) { const p = String(r.code).split('-'); const y = p[1]; next[y] = Math.max(next[y] || 0, parseInt(p[2], 10) || 0); }
      for (const r of missing) {
        const y = String(new Date(r.created || Date.now()).getFullYear());
        next[y] = (next[y] || 0) + 1;
        await conn.query('UPDATE projects SET code = ? WHERE id = ?', [`PRJ-${y}-${String(next[y]).padStart(4, '0')}`, r.id]);
      }
    }
    await ensureColumn(conn, 'notifications', 'link', "VARCHAR(300) DEFAULT ''");
    await ensureColumn(conn, 'company_settings', 'whatsapp_number', "VARCHAR(40) DEFAULT ''");

    // Invoices also appear as quotations (see invoiceQuote.js)
    await ensureColumn(conn, 'quotations', 'source_invoice', 'VARCHAR(20) DEFAULT NULL');
    const { ensureQuoteForInvoice } = require('./invoiceQuote');
    const [orphans] = await conn.query("SELECT * FROM invoices WHERE quotation IS NULL OR quotation = '' OR quotation NOT IN (SELECT id FROM quotations)");
    for (const inv of orphans) await ensureQuoteForInvoice(inv, conn);
    if (orphans.length) console.log(`[migrate] linked ${orphans.length} invoice(s) to quotations`);

    // Phone/desktop notifications (web push): each device that turned them on,
    // and the server's own key pair (created automatically, see webpush.js).
    await conn.query(`CREATE TABLE IF NOT EXISTS staff_contracts (
      id VARCHAR(40) PRIMARY KEY,
      user VARCHAR(40) NOT NULL,
      title VARCHAR(255) DEFAULT '',
      body MEDIUMTEXT,
      version VARCHAR(40) DEFAULT '',
      status VARCHAR(20) NOT NULL DEFAULT 'issued',
      signed_name VARCHAR(200) DEFAULT '',
      signature MEDIUMTEXT,
      signed_at DATETIME NULL,
      signed_ip VARCHAR(64) DEFAULT '',
      document_hash VARCHAR(64) DEFAULT '',
      review_notes TEXT,
      reviewed_by VARCHAR(40) DEFAULT '',
      reviewed_by_name VARCHAR(200) DEFAULT '',
      reviewed_at DATETIME NULL,
      created DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_staff_contracts_user (user)
    )`);
    await conn.query(`CREATE TABLE IF NOT EXISTS push_subscriptions (
      id VARCHAR(20) PRIMARY KEY,
      user VARCHAR(20) NOT NULL,
      endpoint VARCHAR(1000) NOT NULL,
      p256dh VARCHAR(200) NOT NULL,
      auth VARCHAR(100) NOT NULL,
      user_agent VARCHAR(300) DEFAULT '',
      created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_push_user (user)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await conn.query(`CREATE TABLE IF NOT EXISTS app_secrets (
      name VARCHAR(60) PRIMARY KEY,
      value TEXT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

    // Client app: phone + PIN sign-in, service requests from the app,
    // announcements, ratings and reminders.
    await ensureColumn(conn, 'users', 'pin_hash', 'VARCHAR(100) DEFAULT NULL');
    await ensureColumn(conn, 'users', 'signup_source', "VARCHAR(10) DEFAULT ''");
    // When a client accepted the Terms of Use & Privacy Notice, and which version.
    await ensureColumn(conn, 'users', 'terms_accepted_at', 'DATETIME NULL');
    await ensureColumn(conn, 'users', 'terms_version', "VARCHAR(20) DEFAULT ''");
    await ensureEnumValue(conn, 'rfqs', 'source', 'app', "ENUM('website','manual','app') NOT NULL DEFAULT 'manual'");
    for (const [col, def] of [
      ['kind', "VARCHAR(30) DEFAULT ''"],
      ['preferred_time', "VARCHAR(120) DEFAULT ''"],
      ['scheduled_for', "VARCHAR(20) DEFAULT ''"],
      ['technician_name', "VARCHAR(200) DEFAULT ''"],
      ['client_note', "VARCHAR(1000) DEFAULT ''"],
      ['project', 'VARCHAR(20) DEFAULT NULL'],
      // Technician on the way, reschedule asks, location, voice note, site.
      ['on_the_way_at', 'DATETIME NULL'],
      ['reschedule_request', "VARCHAR(500) DEFAULT ''"],
      ['reschedule_requested_at', 'DATETIME NULL'],
      ['latitude', 'DECIMAL(10,7) NULL'],
      ['longitude', 'DECIMAL(10,7) NULL'],
      ['voice_note', 'VARCHAR(20) DEFAULT NULL'],
      ['site', 'VARCHAR(20) DEFAULT NULL'],
    ]) await ensureColumn(conn, 'rfqs', col, def);
    // The client's answer to a quotation from the app.
    await ensureColumn(conn, 'quotations', 'client_response_note', "VARCHAR(1000) DEFAULT ''");
    await ensureColumn(conn, 'quotations', 'responded_at', 'DATETIME NULL');
    // Emailing quotations and invoices from the ERP (routes/docEmail.js).
    for (const t of ['quotations', 'invoices']) {
      await ensureColumn(conn, t, 'emailed_at', 'DATETIME NULL');
      await ensureColumn(conn, t, 'emailed_to', "VARCHAR(500) DEFAULT ''");
    }
    // "Send to app": a client sees a quotation/invoice only once it has been shared.
    // The first time, documents they can already see are marked as shared.
    for (const [t, where] of [['quotations', "status <> 'draft' AND (source_invoice IS NULL OR source_invoice = '')"], ['invoices', "status NOT IN ('draft', 'cancelled')"]]) {
      const [has] = await conn.query("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = 'shared_at'", [t]);
      if (has[0].n) continue;
      await ensureColumn(conn, t, 'shared_at', 'DATETIME NULL');
      await conn.query(`UPDATE ${t} SET shared_at = UTC_TIMESTAMP() WHERE ${where}`);
    }
    for (const c of ['quote_email_subject', 'invoice_email_subject']) await ensureColumn(conn, 'company_settings', c, "VARCHAR(200) DEFAULT ''");
    for (const c of ['quote_email_body', 'invoice_email_body']) await ensureColumn(conn, 'company_settings', c, 'TEXT NULL');
    await ensureColumn(conn, 'company_settings', 'quote_next_steps', 'TEXT NULL');
    await ensureColumn(conn, 'company_settings', 'company_inbox', "VARCHAR(200) DEFAULT ''");
    // Orvio: a business under RUNHTec's books. Each quote, invoice, payment and cost is tagged with its business,
    // and Orvio's own profile (name, logo, bank, footer) lives in business_profiles.
    for (const t of ['quotations', 'invoices', 'payments', 'project_costs']) await ensureColumn(conn, t, 'business', "VARCHAR(20) NOT NULL DEFAULT 'runhtec'");
    await conn.query(`CREATE TABLE IF NOT EXISTS business_profiles (
      id VARCHAR(20) PRIMARY KEY,
      code VARCHAR(20) NOT NULL DEFAULT '',
      company_name VARCHAR(200) DEFAULT '',
      company_tagline VARCHAR(300) DEFAULT '',
      company_address TEXT,
      company_phone VARCHAR(60) DEFAULT '',
      company_email VARCHAR(200) DEFAULT '',
      company_website VARCHAR(200) DEFAULT '',
      company_registration_number VARCHAR(100) DEFAULT '',
      logo VARCHAR(200) DEFAULT '',
      bank_name VARCHAR(200) DEFAULT '',
      account_name VARCHAR(200) DEFAULT '',
      account_number VARCHAR(100) DEFAULT '',
      branch_code VARCHAR(50) DEFAULT '',
      swift_code VARCHAR(50) DEFAULT '',
      currency VARCHAR(10) DEFAULT 'RWF',
      invoice_footer_text TEXT,
      default_terms_conditions TEXT,
      default_payment_instructions TEXT,
      quote_prefix VARCHAR(20) DEFAULT 'ORV-Q',
      invoice_prefix VARCHAR(20) DEFAULT 'ORV-INV',
      created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated DATETIME NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    const [orvioRow] = await conn.query("SELECT id FROM business_profiles WHERE code = 'orvio' LIMIT 1");
    if (!orvioRow.length) await conn.query("INSERT INTO business_profiles (id, code, company_name, company_tagline, currency) VALUES (LEFT(REPLACE(UUID(), '-', ''), 15), 'orvio', 'Orvio', 'Systems that make everything easy.', 'RWF')");
    // A client can have several sites (home, office, branch…).
    await conn.query(`CREATE TABLE IF NOT EXISTS client_sites (
      id VARCHAR(20) PRIMARY KEY,
      client VARCHAR(20) NOT NULL,
      name VARCHAR(150) NOT NULL DEFAULT '',
      address VARCHAR(500) DEFAULT '',
      latitude DECIMAL(10,7) NULL,
      longitude DECIMAL(10,7) NULL,
      contact_name VARCHAR(150) DEFAULT '',
      contact_phone VARCHAR(40) DEFAULT '',
      notes VARCHAR(1000) DEFAULT '',
      created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_sites_client (client)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await conn.query(`CREATE TABLE IF NOT EXISTS announcements (
      id VARCHAR(20) PRIMARY KEY,
      title VARCHAR(150) NOT NULL DEFAULT '',
      body TEXT,
      audience VARCHAR(60) NOT NULL DEFAULT 'all',
      link VARCHAR(300) DEFAULT '',
      sent_count INT DEFAULT 0,
      created_by VARCHAR(20) DEFAULT NULL,
      created_by_name VARCHAR(200) DEFAULT '',
      created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    // Scheduled news: publish_at is when it should go out; sent_at is set once it has gone out.
    await ensureColumn(conn, 'announcements', 'publish_at', 'DATETIME NULL');
    await ensureColumn(conn, 'announcements', 'sent_at', 'DATETIME NULL');
    await conn.query("UPDATE announcements SET sent_at = created WHERE sent_at IS NULL AND publish_at IS NULL");
    // Project offers: fields on each project, and one row per person invited or responding.
    await ensureColumn(conn, 'projects', 'offers_open', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ensureColumn(conn, 'projects', 'offer_deadline', 'DATE NULL');
    await ensureColumn(conn, 'projects', 'positions_needed', 'INT NOT NULL DEFAULT 0');
    await ensureColumn(conn, 'projects', 'offer_skills', "VARCHAR(500) NOT NULL DEFAULT ''");
    await ensureColumn(conn, 'projects', 'offer_location', "VARCHAR(200) NOT NULL DEFAULT ''");
    await ensureColumn(conn, 'projects', 'offer_summary', 'TEXT NULL');
    await conn.query(`CREATE TABLE IF NOT EXISTS project_offers (
      id VARCHAR(20) PRIMARY KEY,
      project VARCHAR(20) NOT NULL,
      user VARCHAR(20) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'invited',
      interest VARCHAR(20) NOT NULL DEFAULT '',
      available_from DATE NULL,
      available_to DATE NULL,
      role_pref VARCHAR(20) NOT NULL DEFAULT 'either',
      note VARCHAR(1000) NOT NULL DEFAULT '',
      invited_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reminded TINYINT(1) NOT NULL DEFAULT 0,
      responded_at DATETIME NULL,
      decided_at DATETIME NULL,
      decided_by VARCHAR(20) NOT NULL DEFAULT '',
      decision_note VARCHAR(500) NOT NULL DEFAULT '',
      UNIQUE KEY uq_project_offer (project, user)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await conn.query(`CREATE TABLE IF NOT EXISTS ratings (
      id VARCHAR(20) PRIMARY KEY,
      client VARCHAR(20) DEFAULT NULL,
      user VARCHAR(20) DEFAULT NULL,
      user_name VARCHAR(200) DEFAULT '',
      target_type VARCHAR(20) NOT NULL,
      target_id VARCHAR(20) NOT NULL,
      target_title VARCHAR(200) DEFAULT '',
      rating TINYINT NOT NULL,
      comment VARCHAR(1000) DEFAULT '',
      created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_rating_target (target_type, target_id),
      INDEX idx_ratings_client (client)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    await ensureColumn(conn, 'maintenance_contracts', 'last_reminded', "VARCHAR(20) DEFAULT ''");
    await ensureColumn(conn, 'job_applications', 'campaign', "VARCHAR(255) NOT NULL DEFAULT ''");
    await ensureColumn(conn, 'equipment', 'last_reminded', "VARCHAR(20) DEFAULT ''");
    await ensureColumn(conn, 'equipment', 'warranty_reminded', 'TINYINT(1) NOT NULL DEFAULT 0');
    await ensureColumn(conn, 'invoices', 'due_reminded', 'TINYINT(1) NOT NULL DEFAULT 0');

    // Leads who already accepted a quotation or have a project are clients now.
    const [act] = await conn.query(`UPDATE clients SET status = 'active' WHERE status = 'lead' AND (
      id IN (SELECT client FROM quotations WHERE status = 'accepted' AND client IS NOT NULL)
      OR id IN (SELECT client FROM projects WHERE status <> 'cancelled' AND client IS NOT NULL))`);
    if (act.affectedRows) console.log(`[migrate] ${act.affectedRows} lead(s) marked active`);

    // Staff profiles: new accounts must complete their profile before using
    // the ERP. Accounts that already existed are not locked out.
    if (await ensureColumn(conn, 'users', 'profile_completed', 'TINYINT(1) NOT NULL DEFAULT 0')) {
      await conn.query('UPDATE users SET profile_completed = 1');
    }
    // Who may upload documents — assigned by the Super Admin. Office staff who
    // could already upload keep that right; technicians start without it.
    if (await ensureColumn(conn, 'users', 'can_upload_documents', 'TINYINT(1) NOT NULL DEFAULT 0')) {
      await conn.query("UPDATE users SET can_upload_documents = 1 WHERE role IN ('project_manager','hr','sales','accountant')");
    }
    // Fleet module access, granted by an administrator. Admins always have access without this flag.
    await ensureColumn(conn, 'users', 'can_manage_fleet', 'TINYINT(1) NOT NULL DEFAULT 0');
    // Avelou Cafe access, granted the same way.
    await ensureColumn(conn, 'users', 'can_manage_cafe', 'TINYINT(1) NOT NULL DEFAULT 0');
    // Quotations carry no payment information. Where Settings still holds the old standard "What happens next"
    // text (it ended with a payment reference line), clear it so the new standard text is used. Edited text is kept.
    await conn.query("UPDATE company_settings SET quote_next_steps = '' WHERE quote_next_steps = ?", [
      `1. Review this quotation. If anything needs to change, we will gladly adjust it.
2. Approve it in the My RUNHTec app (if we sent it to your app), or reply to our email or call us.
3. Once approved, we will send your invoice with the payment details.
4. Please use the invoice number as your payment reference.`,
    ]);
  } finally {
    conn.release();
  }
}

module.exports = { runMigrations };
