// Fleet pages. Each one talks to /api/fleet through the ERP's API client, which sends the sign-in token.
import { useEffect, useState } from 'react';
import pb from '@/lib/pocketbaseClient';
import { Bike, Zap, Users, Wallet, AlertTriangle } from 'lucide-react';

// RUNHTec brand (burgundy, with the logo's red and blue) plus green for the electric fleet.
const BRAND = { burgundy: '#881946', red: '#d92d3a', blue: '#0a50c8', green: '#16a34a', amber: '#d97706' };

const rwf = (n) => `RWF ${Number(n || 0).toLocaleString('en-US')}`;
const today = () => new Date().toISOString().slice(0, 10);
const METHODS = [['mtn_momo', 'MTN MoMo'], ['airtel_money', 'Airtel Money'], ['cash', 'Cash'], ['bank', 'Bank']];
const EXPENSE_CATS = [['fuel', 'Fuel'], ['repair', 'Repair'], ['servicing', 'Servicing'], ['spare_parts', 'Spare parts'], ['insurance', 'Insurance'], ['gps_subscription', 'GPS subscription'], ['other', 'Other']];

const input = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';
const btn = 'h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50';
const btnGhost = 'h-8 rounded-lg border border-border px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50';
const card = 'rounded-xl border border-border bg-card p-5 shadow-sm';
const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground';
const td = 'px-3 py-2 text-sm text-foreground';

// Shows a message that is safe to read: errors come from the server with user-facing wording.
function Notice({ msg }) {
  if (!msg?.text) return null;
  const cls = msg.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700';
  return <div className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>{msg.text}</div>;
}

function Field({ label, children }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

// Runs an API call, then shows its result or its error. Returns true on success.
function useAction() {
  const [msg, setMsg] = useState(null);
  const run = async (fn, okText) => {
    try {
      await fn();
      setMsg({ type: 'ok', text: okText });
      return true;
    } catch (err) {
      setMsg({ type: 'error', text: err.message || 'Something went wrong. Please try again.' });
      return false;
    }
  };
  return [msg, run];
}

// Opens a server-made page (such as a receipt) with the sign-in header, since a plain link cannot send it.
async function openAuthed(path) {
  const res = await fetch(`${pb.apiUrl}${path}`, { headers: { Authorization: `Bearer ${pb.authStore.token}` } });
  if (!res.ok) throw new Error('Could not open this page. Please try again.');
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank', 'noopener');
}

// ---------- Dashboard ----------

export function FleetDashboard() {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    pb.get('/api/fleet/dashboard').then(setD).catch((e) => setErr(e.message));
  }, []);
  if (err) return <Notice msg={{ type: 'error', text: err }} />;
  if (!d) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const m = d.motorcycles || {};
  const exp = d.expiring_within_30_days;
  const assigned = m.assigned || 0;
  const available = m.available || 0;
  const inService = m.maintenance || 0;
  const total = assigned + available + inService;
  const attention = [
    ['Insurance expiring in 30 days', exp.insurance, BRAND.red],
    ['Inspection expiring in 30 days', exp.inspection, BRAND.amber],
    ['Rider licences expiring in 30 days', exp.licences, BRAND.amber],
    ['Services due in the next 14 days', d.services_due_within_14_days, BRAND.blue],
  ];
  return (
    <div className="space-y-6">
      <section
        className="relative overflow-hidden rounded-2xl p-6 text-white shadow-md"
        style={{ background: `radial-gradient(circle at 100% 0%, rgba(22,163,74,0.45), transparent 45%), linear-gradient(120deg, ${BRAND.burgundy}, #5b0f2f)` }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-white/70">RUNHTec electric fleet</p>
            <h2 className="mt-1 text-2xl font-bold">Today at a glance</h2>
            <p className="mt-1 text-sm text-white/80">{d.active_riders} active riders · {d.overdue_riders} overdue</p>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white shadow" style={{ background: BRAND.green }}>
            <Zap className="h-4 w-4" /> Electric fleet
          </span>
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Motorcycles" value={total} note={`${assigned} assigned · ${available} available · ${inService} in service`} color={BRAND.burgundy} icon={Bike} />
        <Stat label="Active riders" value={d.active_riders} note="Riders currently active on the fleet" color={BRAND.green} icon={Users} />
        <Stat label="Net owed by riders" value={rwf(d.net_owed)} note={`${d.overdue_riders} rider(s) overdue`} color={BRAND.blue} icon={Wallet} />
        <Stat label="Charges due today" value={rwf(d.due_today.due)} note={`${d.due_today.riders_charged} charge(s). Riders are charged every 2 days`} color={BRAND.red} icon={AlertTriangle} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className={`${card} lg:col-span-2`}>
          <h2 className="mb-4 font-semibold text-foreground">Motorcycle status</h2>
          <div className="flex h-3 overflow-hidden rounded-full bg-muted">
            {[[assigned, BRAND.green, 'Assigned'], [available, BRAND.blue, 'Available'], [inService, BRAND.red, 'In service']].map(([n, c, l]) => (
              n > 0 && <span key={l} title={`${l}: ${n}`} style={{ width: `${(n / (total || 1)) * 100}%`, background: c }} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-5 text-xs text-muted-foreground">
            {[[assigned, BRAND.green, 'Assigned'], [available, BRAND.blue, 'Available'], [inService, BRAND.red, 'In service']].map(([n, c, l]) => (
              <span key={l} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />{l}: <b className="text-foreground">{n}</b></span>
            ))}
          </div>
        </div>

        <div className={card}>
          <h2 className="mb-4 font-semibold text-foreground">Needs attention</h2>
          <ul className="space-y-2">
            {attention.map(([label, n, c]) => (
              <li key={label} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 py-2 pl-3 pr-3 text-sm" style={{ borderLeft: `4px solid ${c}` }}>
                <span className="text-foreground">{label}</span>
                <b style={{ color: c }}>{n}</b>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, note, color, icon: Icon }) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-card p-5 shadow-sm">
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: color }} />
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-bold text-foreground">{value}</p>
        </div>
        <span className="rounded-lg p-2 text-white" style={{ background: color }}><Icon className="h-5 w-5" /></span>
      </div>
      {note && <p className="mt-2 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

// ---------- Motorcycles ----------

export function FleetMotorcycles() {
  const [rows, setRows] = useState([]);
  const [riders, setRiders] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ registration_no: '', make: '', model: '', year: '', colour: '' });
  const [assign, setAssign] = useState({});
  const [msg, run] = useAction();

  const load = () => pb.get(`/api/fleet/motorcycles?q=${encodeURIComponent(q)}`).then((r) => setRows(r.motorcycles));
  useEffect(() => { load().catch(() => {}); pb.get('/api/fleet/riders?status=active').then((r) => setRiders(r.riders)).catch(() => {}); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await pb.post('/api/fleet/motorcycles', form);
      setForm({ registration_no: '', make: '', model: '', year: '', colour: '' });
      await load();
    }, 'Motorcycle added.');
  };
  const doAssign = (id) => run(async () => {
    // The server applies the standard daily rate (RWF 6,000, no charge on Sundays) unless a different one is sent.
    await pb.post(`/api/fleet/motorcycles/${id}/assign`, { rider_id: assign[id] });
    await load();
  }, 'Motorcycle assigned. Daily charges start now.');
  const doUnassign = (id) => run(async () => {
    if (!window.confirm('End this assignment? Unpaid charges after today are removed. Paid history is kept.')) return;
    await pb.post(`/api/fleet/motorcycles/${id}/unassign`, {});
    await load();
  }, 'Motorcycle unassigned.');

  return (
    <div className="space-y-6">
      <Notice msg={msg} />
      <form onSubmit={add} className={`${card} grid gap-3 sm:grid-cols-5`}>
        <Field label="Registration"><input className={input} required value={form.registration_no} onChange={(e) => setForm({ ...form, registration_no: e.target.value })} /></Field>
        <Field label="Make"><input className={input} required value={form.make} onChange={(e) => setForm({ ...form, make: e.target.value })} /></Field>
        <Field label="Model"><input className={input} required value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} /></Field>
        <Field label="Year"><input className={input} inputMode="numeric" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} /></Field>
        <div className="flex items-end"><button className={`${btn} w-full`}>Add motorcycle</button></div>
      </form>
      <input className={input} placeholder="Search registration, make, model or rider" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full">
          <thead className="bg-muted/50"><tr><th className={th}>Registration</th><th className={th}>Make / model</th><th className={th}>Status</th><th className={th}>Rider</th><th className={th}>Actions</th></tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((m) => (
              <tr key={m.id}>
                <td className={td}>{m.registration_no}</td>
                <td className={td}>{m.make} {m.model}{m.year ? ` (${m.year})` : ''}</td>
                <td className={td}>{m.status}</td>
                <td className={td}>{m.rider_name || '-'}</td>
                <td className={`${td} space-x-2`}>
                  {m.rider_id ? (
                    <button className={btnGhost} onClick={() => doUnassign(m.id)}>Unassign</button>
                  ) : m.status === 'available' ? (
                    <span className="inline-flex gap-2">
                      <select className={`${input} w-44`} value={assign[m.id] || ''} onChange={(e) => setAssign({ ...assign, [m.id]: e.target.value })}>
                        <option value="">Choose rider</option>
                        {riders.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
                      </select>
                      <button className={btnGhost} disabled={!assign[m.id]} onClick={() => doAssign(m.id)}>Assign</button>
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className={td} colSpan={5}>No motorcycles yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Riders ----------

export function FleetRiders() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ full_name: '', phone: '', national_id: '', licence_no: '', licence_expiry: '', emergency_name: '', emergency_phone: '' });
  const [msg, run] = useAction();

  const load = () => pb.get(`/api/fleet/riders?q=${encodeURIComponent(q)}`).then((r) => setRows(r.riders));
  useEffect(() => { load().catch(() => {}); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await pb.post('/api/fleet/riders', form);
      setForm({ full_name: '', phone: '', national_id: '', licence_no: '', licence_expiry: '', emergency_name: '', emergency_phone: '' });
      await load();
    }, 'Rider added.');
  };
  const setStatus = (id, status) => run(async () => {
    await pb.post(`/api/fleet/riders/${id}/status`, { status });
    await load();
  }, `Rider set to ${status}.`);
  // Creates the rider's private link. The old link stops working. The link is shown once, so it must be copied then.
  const makeLink = (id) => run(async () => {
    const r = await pb.post(`/api/fleet/riders/${id}/portal-link`, {});
    window.prompt('Copy this private link and send it to the rider. It is shown only once.', `${window.location.origin}${r.path}`);
  }, '');
  const showBalance = (id) => run(async () => {
    const r = await pb.get(`/api/fleet/riders/${id}`);
    window.alert(`${r.rider.full_name}\nBalance: ${r.balance > 0 ? `${rwf(r.balance)} owed` : r.balance < 0 ? `${rwf(-r.balance)} credit` : 'settled'}`);
  }, '');

  return (
    <div className="space-y-6">
      <Notice msg={msg} />
      <form onSubmit={add} className={`${card} grid gap-3 sm:grid-cols-4`}>
        <Field label="Full name"><input className={input} required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
        <Field label="Phone"><input className={input} required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="National ID"><input className={input} value={form.national_id} onChange={(e) => setForm({ ...form, national_id: e.target.value })} /></Field>
        <Field label="Licence number"><input className={input} value={form.licence_no} onChange={(e) => setForm({ ...form, licence_no: e.target.value })} /></Field>
        <Field label="Licence expiry"><input className={input} type="date" value={form.licence_expiry} onChange={(e) => setForm({ ...form, licence_expiry: e.target.value })} /></Field>
        <Field label="Emergency contact"><input className={input} value={form.emergency_name} onChange={(e) => setForm({ ...form, emergency_name: e.target.value })} /></Field>
        <Field label="Emergency phone"><input className={input} value={form.emergency_phone} onChange={(e) => setForm({ ...form, emergency_phone: e.target.value })} /></Field>
        <div className="flex items-end"><button className={`${btn} w-full`}>Add rider</button></div>
      </form>
      <input className={input} placeholder="Search name, phone or registration" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full">
          <thead className="bg-muted/50"><tr><th className={th}>Name</th><th className={th}>Phone</th><th className={th}>Motorcycle</th><th className={th}>Status</th><th className={th}>Balance</th><th className={th}>Actions</th></tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{r.full_name}</td>
                <td className={td}>{r.phone}</td>
                <td className={td}>{r.registration_no || '-'}</td>
                <td className={td}>{r.status}</td>
                <td className={td}>{r.balance > 0 ? `${rwf(r.balance)} owed` : r.balance < 0 ? `${rwf(-r.balance)} credit` : 'Settled'}</td>
                <td className={`${td} space-x-2`}>
                  <button className={btnGhost} onClick={() => showBalance(r.id)}>Details</button>
                  <button className={btnGhost} onClick={() => makeLink(r.id)}>Portal link</button>
                  {r.status === 'active' ? <button className={btnGhost} onClick={() => setStatus(r.id, 'suspended')}>Suspend</button> : <button className={btnGhost} onClick={() => setStatus(r.id, 'active')}>Reactivate</button>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className={td} colSpan={6}>No riders yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Payments ----------

export function FleetPayments() {
  const [rows, setRows] = useState([]);
  const [riders, setRiders] = useState([]);
  const [form, setForm] = useState({ rider_id: '', amount: '', paid_on: today(), method: 'mtn_momo', reference: '', notes: '' });
  const [msg, run] = useAction();

  const load = () => pb.get('/api/fleet/payments').then((r) => setRows(r.payments));
  useEffect(() => {
    load().catch(() => {});
    pb.get('/api/fleet/riders').then((r) => setRiders(r.riders)).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await pb.post('/api/fleet/payments', form);
      setForm({ ...form, amount: '', reference: '', notes: '' });
      await load();
    }, 'Payment recorded. It has been applied to the oldest unpaid charges.');
  };

  return (
    <div className="space-y-6">
      <Notice msg={msg} />
      <form onSubmit={add} className={`${card} grid gap-3 sm:grid-cols-4`}>
        <Field label="Rider">
          <select className={input} required value={form.rider_id} onChange={(e) => setForm({ ...form, rider_id: e.target.value })}>
            <option value="">Choose rider</option>
            {riders.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
          </select>
        </Field>
        <Field label="Amount (RWF)"><input className={input} required inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
        <Field label="Date"><input className={input} type="date" required value={form.paid_on} onChange={(e) => setForm({ ...form, paid_on: e.target.value })} /></Field>
        <Field label="Method">
          <select className={input} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
            {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Transaction reference"><input className={input} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
        <Field label="Notes"><input className={input} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div className="flex items-end sm:col-span-2"><button className={`${btn} w-full`}>Record payment</button></div>
      </form>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full">
          <thead className="bg-muted/50"><tr><th className={th}>Date</th><th className={th}>Rider</th><th className={th}>Amount</th><th className={th}>Method</th><th className={th}>Reference</th><th className={th}>Receipt</th></tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((p) => (
              <tr key={p.id}>
                <td className={td}>{String(p.paid_on).slice(0, 10)}</td>
                <td className={td}>{p.rider_name}</td>
                <td className={td}>{rwf(p.amount)}</td>
                <td className={td}>{p.method.replace('_', ' ')}</td>
                <td className={td}>{p.reference || '-'}</td>
                <td className={td}><button className={btnGhost} onClick={() => openAuthed(`/api/fleet/payments/${p.id}/receipt`).catch((e) => window.alert(e.message))}>Open</button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className={td} colSpan={6}>No payments yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Expenses ----------

export function FleetExpenses() {
  const [rows, setRows] = useState([]);
  const [motos, setMotos] = useState([]);
  const [form, setForm] = useState({ expense_date: today(), category: 'fuel', amount: '', description: '', motorcycle_id: '' });
  const [msg, run] = useAction();

  const load = () => pb.get('/api/fleet/expenses').then((r) => setRows(r.expenses));
  useEffect(() => {
    load().catch(() => {});
    pb.get('/api/fleet/motorcycles').then((r) => setMotos(r.motorcycles)).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await pb.post('/api/fleet/expenses', form);
      setForm({ ...form, amount: '', description: '' });
      await load();
    }, 'Expense saved.');
  };

  return (
    <div className="space-y-6">
      <Notice msg={msg} />
      <form onSubmit={add} className={`${card} grid gap-3 sm:grid-cols-3`}>
        <Field label="Date"><input className={input} type="date" required value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} /></Field>
        <Field label="Category">
          <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {EXPENSE_CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Amount (RWF)"><input className={input} required inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
        <Field label="Description"><input className={input} required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <Field label="Motorcycle (optional)">
          <select className={input} value={form.motorcycle_id} onChange={(e) => setForm({ ...form, motorcycle_id: e.target.value })}>
            <option value="">General</option>
            {motos.map((m) => <option key={m.id} value={m.id}>{m.registration_no}</option>)}
          </select>
        </Field>
        <div className="flex items-end"><button className={`${btn} w-full`}>Save expense</button></div>
      </form>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full">
          <thead className="bg-muted/50"><tr><th className={th}>Date</th><th className={th}>Category</th><th className={th}>Description</th><th className={th}>Motorcycle</th><th className={th}>Amount</th></tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((e) => (
              <tr key={e.id}>
                <td className={td}>{String(e.expense_date).slice(0, 10)}</td>
                <td className={td}>{e.category.replace('_', ' ')}</td>
                <td className={td}>{e.description}</td>
                <td className={td}>{e.registration_no || 'General'}</td>
                <td className={td}>{rwf(e.amount)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className={td} colSpan={5}>No expenses yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Maintenance ----------

export function FleetMaintenance() {
  const [rows, setRows] = useState([]);
  const [due, setDue] = useState([]);
  const [motos, setMotos] = useState([]);
  const [form, setForm] = useState({ motorcycle_id: '', service_type: '', service_date: today(), odometer_km: '', cost: '', next_service_date: '', notes: '' });
  const [msg, run] = useAction();

  const load = () => Promise.all([
    pb.get('/api/fleet/maintenance').then((r) => setRows(r.records)),
    pb.get('/api/fleet/maintenance/due').then((r) => setDue(r.due)),
  ]);
  useEffect(() => {
    load().catch(() => {});
    pb.get('/api/fleet/motorcycles').then((r) => setMotos(r.motorcycles)).catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await pb.post('/api/fleet/maintenance', form);
      setForm({ ...form, service_type: '', odometer_km: '', cost: '', next_service_date: '', notes: '' });
      await load();
    }, 'Service record saved.');
  };

  return (
    <div className="space-y-6">
      <Notice msg={msg} />
      {due.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <p className="mb-1 font-semibold">Services due soon</p>
          <ul className="list-disc pl-5">{due.map((d) => <li key={d.id}>{d.registration_no}: {d.service_type} due {String(d.next_service_date).slice(0, 10)}</li>)}</ul>
        </div>
      )}
      <form onSubmit={add} className={`${card} grid gap-3 sm:grid-cols-4`}>
        <Field label="Motorcycle">
          <select className={input} required value={form.motorcycle_id} onChange={(e) => setForm({ ...form, motorcycle_id: e.target.value })}>
            <option value="">Choose motorcycle</option>
            {motos.map((m) => <option key={m.id} value={m.id}>{m.registration_no}</option>)}
          </select>
        </Field>
        <Field label="Service type"><input className={input} required value={form.service_type} onChange={(e) => setForm({ ...form, service_type: e.target.value })} /></Field>
        <Field label="Service date"><input className={input} type="date" required value={form.service_date} onChange={(e) => setForm({ ...form, service_date: e.target.value })} /></Field>
        <Field label="Odometer (km)"><input className={input} inputMode="numeric" value={form.odometer_km} onChange={(e) => setForm({ ...form, odometer_km: e.target.value })} /></Field>
        <Field label="Cost (RWF)"><input className={input} inputMode="numeric" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></Field>
        <Field label="Next service date"><input className={input} type="date" value={form.next_service_date} onChange={(e) => setForm({ ...form, next_service_date: e.target.value })} /></Field>
        <Field label="Notes"><input className={input} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <div className="flex items-end"><button className={`${btn} w-full`}>Save service</button></div>
      </form>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full">
          <thead className="bg-muted/50"><tr><th className={th}>Date</th><th className={th}>Motorcycle</th><th className={th}>Service</th><th className={th}>Km</th><th className={th}>Cost</th><th className={th}>Next due</th></tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={td}>{String(r.service_date).slice(0, 10)}</td>
                <td className={td}>{r.registration_no}</td>
                <td className={td}>{r.service_type}</td>
                <td className={td}>{r.odometer_km ?? '-'}</td>
                <td className={td}>{rwf(r.cost)}</td>
                <td className={td}>{r.next_service_date ? String(r.next_service_date).slice(0, 10) : '-'}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className={td} colSpan={6}>No service records yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Reports ----------

export function FleetReports() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [summary, setSummary] = useState(null);
  const [msg, run] = useAction();

  const load = () => run(async () => {
    setSummary(await pb.get(`/api/fleet/reports/monthly?month=${encodeURIComponent(month)}`));
  }, '');
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const downloadCsv = async () => {
    try {
      const res = await fetch(`${pb.apiUrl}/api/fleet/reports/monthly?month=${encodeURIComponent(month)}&format=csv`, { headers: { Authorization: `Bearer ${pb.authStore.token}` } });
      if (!res.ok) throw new Error('Could not download the report.');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = `fleet-${month}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { window.alert(e.message); }
  };

  return (
    <div className="space-y-6">
      <Notice msg={msg} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Month"><input className={`${input} w-44`} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
        <button className={btn} onClick={load}>Show</button>
        <button className={btnGhost} onClick={downloadCsv}>Download CSV</button>
      </div>
      {summary && (
        <div className={`${card} space-y-2 text-sm`}>
          <p>Income received: <strong>{rwf(summary.income)}</strong></p>
          <p>Charged to riders: <strong>{rwf(summary.charged)}</strong></p>
          <p>Maintenance cost: <strong>{rwf(summary.maintenance_cost)}</strong></p>
          <p>Total expenses (including maintenance): <strong>{rwf(summary.total_expenses)}</strong></p>
          <p>Net: <strong>{rwf(summary.net)}</strong></p>
          {summary.expenses_by_category.length > 0 && (
            <ul className="list-disc pl-5 text-muted-foreground">
              {summary.expenses_by_category.map((c) => <li key={c.category}>{c.category.replace('_', ' ')}: {rwf(c.total)}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
