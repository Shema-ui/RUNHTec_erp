-- Approval trail for money records (project costs, invoices, payments).
-- Every submission, approval, rejection and material change is one row, so the
-- record shows who approved what and when. Rows are never edited or deleted.
CREATE TABLE IF NOT EXISTS approval_events (
  id VARCHAR(20) PRIMARY KEY,
  entity VARCHAR(30) NOT NULL,
  entity_id VARCHAR(20) NOT NULL,
  event VARCHAR(20) NOT NULL,
  step VARCHAR(30) NOT NULL DEFAULT '',
  actor VARCHAR(20) DEFAULT NULL,
  actor_name VARCHAR(200) NOT NULL DEFAULT '',
  actor_role VARCHAR(30) NOT NULL DEFAULT '',
  note VARCHAR(500) NOT NULL DEFAULT '',
  created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_approval_entity (entity, entity_id, created)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Simple client agreement, made from an accepted quotation. The typed name and
-- time are the client's signature. The text is a template that needs lawyer review.
CREATE TABLE IF NOT EXISTS client_agreements (
  id VARCHAR(20) PRIMARY KEY,
  client VARCHAR(20) NOT NULL,
  quotation VARCHAR(20) DEFAULT NULL,
  project VARCHAR(20) DEFAULT NULL,
  title VARCHAR(200) NOT NULL DEFAULT '',
  body MEDIUMTEXT,
  content_hash CHAR(64) NOT NULL DEFAULT '',
  signed_name VARCHAR(200) NOT NULL DEFAULT '',
  signed_at DATETIME DEFAULT NULL,
  signed_ip VARCHAR(64) NOT NULL DEFAULT '',
  signed_agent VARCHAR(300) NOT NULL DEFAULT '',
  created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_agreement_client (client),
  INDEX idx_agreement_quote (quotation)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Records made before the approval chain. Each record with no approval history
-- gets one 'submitted' row, so it enters the queue. Ones already sent, paid,
-- completed or approved also get their approval rows, so nothing already out is stopped.
-- This runs on every start, so it only touches records that have no history of their own
-- yet, and the IDs are fixed. Records made after this change are never touched.
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('s', i.id), 'invoices', i.id, 'submitted', '', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', i.created FROM invoices i
  WHERE NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = i.id);
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('a', i.id), 'invoices', i.id, 'approved', 'accountant', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', i.created FROM invoices i
  WHERE i.status IN ('sent', 'paid') AND EXISTS (SELECT 1 FROM approval_events e WHERE e.id = CONCAT('s', i.id))
    AND NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = i.id AND e.actor_name <> 'Before approvals');
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('f', i.id), 'invoices', i.id, 'approved', 'super_admin', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', i.created FROM invoices i
  WHERE i.status IN ('sent', 'paid') AND EXISTS (SELECT 1 FROM approval_events e WHERE e.id = CONCAT('s', i.id))
    AND NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = i.id AND e.actor_name <> 'Before approvals');
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('s', p.id), 'payments', p.id, 'submitted', '', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', p.created FROM payments p
  WHERE NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = p.id);
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('a', p.id), 'payments', p.id, 'approved', 'accountant', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', p.created FROM payments p
  WHERE p.status = 'completed' AND EXISTS (SELECT 1 FROM approval_events e WHERE e.id = CONCAT('s', p.id))
    AND NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = p.id AND e.actor_name <> 'Before approvals');
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('f', p.id), 'payments', p.id, 'approved', 'super_admin', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', p.created FROM payments p
  WHERE p.status = 'completed' AND EXISTS (SELECT 1 FROM approval_events e WHERE e.id = CONCAT('s', p.id))
    AND NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = p.id AND e.actor_name <> 'Before approvals');
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('s', c.id), 'project_costs', c.id, 'submitted', '', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', c.created FROM project_costs c
  WHERE NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = c.id);
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('a', c.id), 'project_costs', c.id, 'approved', 'accountant', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', c.created FROM project_costs c
  WHERE (c.approved = 1 OR c.paid = 1) AND EXISTS (SELECT 1 FROM approval_events e WHERE e.id = CONCAT('s', c.id))
    AND NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = c.id AND e.actor_name <> 'Before approvals');
INSERT IGNORE INTO approval_events (id, entity, entity_id, event, step, actor, actor_name, actor_role, note, created)
  SELECT CONCAT('f', c.id), 'project_costs', c.id, 'approved', 'super_admin', NULL, 'Before approvals', 'system', 'Recorded before the approval chain', c.created FROM project_costs c
  WHERE (c.approved = 1 OR c.paid = 1) AND EXISTS (SELECT 1 FROM approval_events e WHERE e.id = CONCAT('s', c.id))
    AND NOT EXISTS (SELECT 1 FROM approval_events e WHERE e.entity_id = c.id AND e.actor_name <> 'Before approvals');
