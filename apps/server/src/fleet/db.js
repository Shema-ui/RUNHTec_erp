// Fleet helpers that use the ERP's shared database pool, ID generator and activity log.
const pool = require('../db');
const { genId } = require('../idGen');

// Runs fn inside a transaction. Commits on success and rolls back on any error.
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// Writes to the ERP activity log inside the same transaction as the change, so the log entry
// is saved or rolled back together with it.
async function auditFleet(conn, actor, action, entity, entityId, details) {
  const detail = `${entityId}${details ? ` — ${JSON.stringify(details)}` : ''}`;
  await (conn || pool).query(
    'INSERT INTO activity_logs (id, actor, actor_name, action, detail, created) VALUES (?, ?, ?, ?, ?, NOW())',
    [genId(), actor?.id || '', actor?.name || actor?.email || 'System', `${action} ${entity}`, detail]
  );
}

module.exports = { withTransaction, auditFleet };
