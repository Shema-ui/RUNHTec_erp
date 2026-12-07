import {LayoutDashboard, Contact, Building2, FileQuestion, FileText, FolderKanban, Wrench, Receipt, ReceiptText, CreditCard, Users, BarChart3, FolderArchive, Settings, ShieldCheck, ScrollText, Bell, Tags, MessagesSquare, Truck, Sun, Megaphone, Briefcase, Gift, Bike} from 'lucide-react';

// Primary operating modules. `to` is null for placeholders that are not yet
// wired to a working module (navigation-only per current scope).
export const MODULE_NAV = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, to: '/dashboard' },
  { key: 'crm', label: 'CRM', icon: Contact, to: '/crm' },
  { key: 'clients', label: 'Clients', icon: Building2, to: '/crm/clients' },
  { key: 'rfq', label: 'Request for Quotations', icon: FileQuestion, to: '/rfqs' },
  { key: 'quotations', label: 'Quotations', icon: FileText, to: '/quotations' },
  { key: 'solar_kit', label: 'Solar Kit Builder', icon: Sun, to: '/solar-kit' },
  { key: 'catalog', label: 'Items & Prices', icon: Tags, to: '/items' },
  { key: 'vendors', label: 'Vendors', icon: Truck, to: '/vendors' },
  { key: 'fleet', label: 'Fleet', icon: Bike, to: '/fleet' },
  { key: 'client_messages', label: 'Client Messages', icon: MessagesSquare, to: '/client-messages' },
  { key: 'announcements', label: 'Client App News', icon: Megaphone, to: '/announcements' },
  { key: 'projects', label: 'Projects', icon: FolderKanban, to: '/projects' },
  { key: 'offers', label: 'Project Offers', icon: Briefcase, to: '/offers' },
  { key: 'referrals', label: 'Referrals', icon: Gift, to: '/referrals' },
  { key: 'maintenance', label: 'Maintenance', icon: Wrench, to: '/maintenance' },
  { key: 'invoices', label: 'Invoices', icon: ReceiptText, to: '/invoices' },
  { key: 'payments', label: 'Payments', icon: CreditCard, to: '/payments' },
  { key: 'approvals', label: 'Approvals', icon: ShieldCheck, to: '/approvals' },
  { key: 'hr', label: 'HR & Contractors', icon: Users, to: '/hr' },
  { key: 'expenses', label: 'Expenses', icon: Receipt, to: '/expenses' },
  { key: 'reports', label: 'Reports', icon: BarChart3, to: '/reports' },
  { key: 'documents', label: 'Documents', icon: FolderArchive, to: '/documents' },
  { key: 'notifications', label: 'Notifications', icon: Bell, to: '/notifications' },
  { key: 'settings', label: 'Settings', icon: Settings, to: '/settings' },
];

// Administration modules — restricted to the Super Administrator.
export const ADMIN_NAV = [
  { key: 'users', label: 'User Management', icon: ShieldCheck, to: '/users', roles: ['super_admin'] },
  { key: 'activity', label: 'Activity Logs', icon: ScrollText, to: '/activity', roles: ['super_admin'] },
];
