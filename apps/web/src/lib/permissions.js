// Role-Based Access Control definitions for the RUNHTec Business Portal.
// Central source of truth for both the sidebar (which modules a role can
// see) and route guards (which modules a role can actually open) — one
// definition, used in two places, instead of two lists that can drift.
//
// Actual data-level enforcement (who can create/edit/delete what) lives in
// the PocketBase collection rules (see pb_migrations/1790000005_rbac_
// collection_rules.js). This file controls UI visibility only — it is not
// itself a security boundary, the backend rules are.

export const ROLES = {
  super_admin: {
    key: 'super_admin',
    label: 'Super Administrator',
    description: 'Full control over the portal, users, settings and all modules.',
  },
  admin: {
    key: 'admin',
    label: 'Administrator',
    description: 'Full access to all modules (clients, quotes, projects, finance, HR, costs). Cannot manage users, see the activity log or change company settings.',
  },
  sales: {
    key: 'sales',
    label: 'Sales',
    description: 'Manages leads, clients, RFQs and quotations.',
  },
  project_manager: {
    key: 'project_manager',
    label: 'Project Manager',
    description: 'Manages projects, tasks, maintenance and project documents.',
  },
  accountant: {
    key: 'accountant',
    label: 'Accountant',
    description: 'Manages invoices, payments and financial reports.',
  },
  hr: {
    key: 'hr',
    label: 'HR Officer',
    description: 'Manages contractor applications, the contractor register and project engagements.',
  },
  technician: {
    key: 'technician',
    label: 'Technician',
    description: 'Handles assigned tasks, maintenance jobs and work updates.',
  },
  client: {
    key: 'client',
    label: 'Client (portal)',
    description: 'A client company with access to the client portal: their own projects, shared photos, documents, invoices and messages.',
  },
  vendor: {
    key: 'vendor',
    label: 'Vendor (supplier portal)',
    description: 'A supplier with access to the vendor portal: they add and update only their own items and prices.',
  },
  lead_technician: {
    key: 'lead_technician',
    label: 'Lead Technician',
    description: 'Leads the crew on site: logs work days and site expenses, updates tasks and progress on projects they lead. Cannot see prices or profit.',
  },
};

// Module key -> roles allowed to see/open it. super_admin is implied for
// every module (checked separately in canAccessModule) so it doesn't need
// to be repeated in every array below.
export const MODULE_ACCESS = {
  dashboard: ['sales', 'project_manager', 'accountant', 'technician', 'lead_technician', 'hr'],
  crm: ['sales'],
  clients: ['sales'],
  rfq: ['sales'],
  quotations: ['sales'],
  client_messages: ['sales', 'project_manager', 'accountant', 'hr'],
  // News & offers sent to clients in the app
  announcements: ['sales', 'project_manager'],
  catalog: ['sales', 'accountant', 'project_manager'],
  vendors: ['sales', 'accountant', 'project_manager'],
  // Uses buying prices, so the same people as Vendors.
  solar_kit: ['sales', 'accountant', 'project_manager'],
  projects: ['project_manager', 'technician', 'lead_technician', 'sales', 'accountant', 'hr'],
  // Project offers: staff with matching skills are invited. Managers see the Manage tab.
  offers: ['sales', 'project_manager', 'accountant', 'technician', 'lead_technician', 'hr'],
  // Staff earn referral credit too
  referrals: ['super_admin', 'admin', 'sales', 'project_manager', 'accountant', 'technician', 'lead_technician', 'hr'],
  maintenance: ['project_manager', 'technician', 'lead_technician'],
  invoices: ['accountant'],
  payments: ['accountant'],
  reports: ['accountant'],
  expenses: ['project_manager', 'sales', 'accountant'],
  hr: ['hr', 'project_manager'],
  documents: ['project_manager', 'technician', 'lead_technician', 'hr'],
  notifications: ['sales', 'project_manager', 'accountant', 'technician', 'lead_technician', 'hr'],
  settings: [],
};

export function canAccessModule(user, moduleKey) {
  if (!user || !user.role) return false;
  if (user.role === 'client' || user.role === 'vendor') return false;
  if (user.role === 'super_admin' || user.role === 'admin') return true;
  // The fleet module is granted per person by an administrator (Users page), not by role.
  if (moduleKey === 'fleet') return Number(user.can_manage_fleet) === 1;
  // So is Avelou Cafe, which is a separate business.
  if (moduleKey === 'cafe') return Number(user.can_manage_cafe) === 1;
  const allowed = MODULE_ACCESS[moduleKey];
  return Array.isArray(allowed) && allowed.includes(user.role);
}

export function roleLabel(role) {
  return ROLES[role]?.label || role || 'Unknown';
}

// Document uploads are granted per person by the Super Admin (User Management).
export function canUploadDocs(user) {
  return Boolean(user) && (['super_admin', 'admin'].includes(user.role) || Number(user.can_upload_documents) === 1);
}

// New staff must complete their profile (photo, ID, documents) before the
// rest of the portal opens for them.
export function needsProfile(user) {
  return Boolean(user) && !['super_admin', 'client', 'vendor'].includes(user.role) && Number(user.profile_completed) !== 1;
}

// Staff who have a profile but have not yet signed the agreement and been signed off by HR.
export function needsRegistration(user) {
  return Boolean(user) && !['super_admin', 'admin', 'client', 'vendor'].includes(user.role) && Number(user.registration_complete) === 0;
}

export const isClient = (user) => user?.role === 'client';
export const isVendor = (user) => user?.role === 'vendor';
// Roles shown when creating staff accounts (clients get access from their client profile).
export const STAFF_ROLE_KEYS = ['admin', 'sales', 'project_manager', 'accountant', 'hr', 'technician', 'lead_technician'];
