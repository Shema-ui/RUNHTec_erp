// Fleet module shell: its own header and sub-navigation, separate from the main ERP sidebar.
import { NavLink, Outlet } from 'react-router-dom';

const TABS = [
  { to: '/fleet', label: 'Dashboard', end: true },
  { to: '/fleet/motorcycles', label: 'Motorcycles' },
  { to: '/fleet/riders', label: 'Riders' },
  { to: '/fleet/contracts', label: 'Contracts' },
  { to: '/fleet/payments', label: 'Payments' },
  { to: '/fleet/expenses', label: 'Expenses' },
  { to: '/fleet/maintenance', label: 'Maintenance' },
  { to: '/fleet/reports', label: 'Reports' },
];

export default function FleetLayout() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="text-2xl font-semibold text-foreground">Fleet</h1>
        <p className="text-sm text-muted-foreground">Motorcycles, riders, payments every 2 days, expenses and service.</p>
      </header>
      <nav className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              `-mb-px border-b-2 px-3 py-2 text-sm font-medium ${isActive ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
