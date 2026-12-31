// Avelou Cafe shell: a separate business, so it has its own header and sub-navigation (like Fleet).
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { CAFE_BRAND, CAFE_LOGO } from '@/lib/cafe';

const TABS = [
  { to: '/cafe', label: 'Quotations' },
  { to: '/cafe/customers', label: 'Customers' },
  { to: '/cafe/items', label: 'Menu & prices' },
  { to: '/cafe/details', label: 'Cafe details' },
];

export default function CafeLayout() {
  const { pathname } = useLocation();
  const isActive = (to) => (to === '/cafe' ? pathname === '/cafe' || pathname.startsWith('/cafe/quotations') : pathname.startsWith(to));
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <Link
        to="/dashboard"
        className="inline-flex items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium text-foreground shadow-sm hover:bg-muted"
      >
        <ArrowLeft className="h-4 w-4" /> Back to ERP dashboard
      </Link>
      <header>
        <h1><img src={CAFE_LOGO} alt="Avelou Cafe" className="h-11 w-auto" /></h1>
        <p className="mt-2 text-sm text-muted-foreground">The cafe’s own customers, menu and quotations, separate from RUNHTec.</p>
      </header>
      <nav className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            style={isActive(t.to) ? { borderColor: CAFE_BRAND, color: CAFE_BRAND } : undefined}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${isActive(t.to) ? '' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
