// Avelou Cafe lists (quotations, customers, menu) and the cafe's details. They talk to /api/cafe.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { Loader2, Plus, Save } from 'lucide-react';
import pb from '@/lib/pocketbaseClient';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { formatMoney, CURRENCIES } from '@/lib/money';
import { toBase64Image } from '@/lib/pdfExport';
import { CAFE_LOGO, CAFE_NEXT_STEPS, CAFE_STATUSES } from '@/lib/cafe';
import {
  Field, inputCls, textareaCls, btnPrimary, btnLine, btnDanger, Pill, Card, Empty, Loading, SearchBox, FilterSelect, Toolbar, Modal, fmtDate,
} from '@/components/erp/kit';

const th = 'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground';
const td = 'px-4 py-3 text-sm';
const has = (q, ...vals) => !q.trim() || vals.some((x) => String(x || '').toLowerCase().includes(q.trim().toLowerCase()));

// Loads one list from the server. error is shown instead of an empty list, so a failure never looks like "no data".
function useList(path, key) {
  const [state, setState] = useState({ rows: null, error: '' });
  const load = () => pb.get(path).then((r) => setState({ rows: r[key], error: '' })).catch((e) => setState({ rows: null, error: e.message }));
  useEffect(() => { load(); }, []);
  return { ...state, load };
}

function ListState({ error, rows, empty, children }) {
  if (error) return <Empty>{error}</Empty>;
  if (!rows) return <Loading />;
  if (!rows.length) return <Empty>{empty}</Empty>;
  return children;
}

// ---------- Quotations ----------

export function CafeQuotations() {
  const { rows, error } = useList('/api/cafe/quotations', 'quotations');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const shown = rows?.filter((q) => (status === 'all' || q.status === status) && has(query, q.number, q.bill_to_name, q.bill_to_company));
  return (
    <>
      <Helmet><title>Quotations | Avelou Cafe</title></Helmet>
      <Toolbar>
        <SearchBox value={query} onChange={setQuery} placeholder="Search number or customer" />
        <FilterSelect value={status} onChange={setStatus} allLabel="All statuses" options={Object.entries(CAFE_STATUSES).map(([value, s]) => ({ value, label: s.label }))} />
        <Link to="/cafe/quotations/new" className={btnPrimary}><Plus className="h-4 w-4" /> New quotation</Link>
      </Toolbar>
      <ListState error={error} rows={shown} empty={rows?.length ? 'No quotations match.' : 'No quotations yet. Create the first one with “New quotation”.'}>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
          <table className="w-full">
            <thead className="border-b border-border"><tr>
              <th className={th}>Number</th><th className={th}>Customer</th><th className={`${th} hidden sm:table-cell`}>Event date</th>
              <th className={`${th} hidden sm:table-cell`}>Valid until</th><th className={`${th} text-right`}>Total</th><th className={th}>Status</th>
            </tr></thead>
            <tbody className="divide-y divide-border">
              {shown?.map((q) => (
                <tr key={q.id} className="hover:bg-secondary/40">
                  <td className={td}><Link to={`/cafe/quotations/${q.id}`} className="whitespace-nowrap font-semibold text-primary hover:underline">{q.number}</Link></td>
                  <td className={td}>{q.bill_to_name}{q.bill_to_company && <span className="block text-xs text-muted-foreground">{q.bill_to_company}</span>}</td>
                  <td className={`${td} hidden sm:table-cell`}>{fmtDate(q.event_date) || '—'}</td>
                  <td className={`${td} hidden sm:table-cell`}>{fmtDate(q.valid_until) || '—'}</td>
                  <td className={`${td} whitespace-nowrap text-right font-medium`}>{formatMoney(q.total, q.currency)}</td>
                  <td className={td}><Pill info={CAFE_STATUSES[q.status]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListState>
    </>
  );
}

// ---------- Customers and menu items: one list with an add/edit window ----------

function Records({ title, path, listKey, noun, fields, blank, columns, search, deleteNote, empty }) {
  const { rows, error, load } = useList(path, listKey);
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [edit, setEdit] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busy, setBusy] = useState(false);
  const shown = rows?.filter((r) => has(query, ...search.map((k) => r[k])));

  const act = async (fn, done) => {
    setBusy(true);
    try { await fn(); toast({ title: done }); setEdit(null); setRemoving(null); await load(); } catch (e) { toast({ title: 'Not saved', description: e.message, variant: 'destructive' }); } finally { setBusy(false); }
  };
  const save = (e) => {
    e.preventDefault();
    act(() => (edit.id ? pb.patch(`${path}/${edit.id}`, edit) : pb.post(path, edit)), edit.id ? 'Changes saved' : `${noun} added`);
  };

  return (
    <>
      <Helmet><title>{title} | Avelou Cafe</title></Helmet>
      <Toolbar>
        <SearchBox value={query} onChange={setQuery} placeholder={`Search ${title.toLowerCase()}`} />
        <button type="button" onClick={() => setEdit(blank)} className={btnPrimary}><Plus className="h-4 w-4" /> Add {noun.toLowerCase()}</button>
      </Toolbar>
      <ListState error={error} rows={shown} empty={rows?.length ? 'Nothing matches.' : empty}>
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
          <table className="w-full">
            <thead className="border-b border-border"><tr>{columns.map((c) => <th key={c.label} className={`${th} ${c.cls || ''}`}>{c.label}</th>)}<th className={th}><span className="sr-only">Actions</span></th></tr></thead>
            <tbody className="divide-y divide-border">
              {shown?.map((r) => (
                <tr key={r.id}>
                  {columns.map((c) => <td key={c.label} className={`${td} ${c.cls || ''}`}>{c.show(r) || '—'}</td>)}
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <button type="button" onClick={() => setEdit(r)} className="px-2 font-medium text-primary hover:underline">Edit</button>
                    <button type="button" onClick={() => setRemoving(r)} className="px-2 font-medium text-rose-600 hover:underline">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListState>

      <Modal open={Boolean(edit)} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${noun.toLowerCase()}` : `Add ${noun.toLowerCase()}`}>
        {edit && (
          <form onSubmit={save} className="space-y-4">
            {fields.map((f) => (
              <Field key={f.key} label={f.label} required={f.required}>
                <input className={inputCls} aria-label={f.label} required={f.required} {...f.input} value={edit[f.key] ?? ''} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })} />
              </Field>
            ))}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEdit(null)} className={btnLine}>Cancel</button>
              <button type="submit" disabled={busy} className={btnPrimary}>Save</button>
            </div>
          </form>
        )}
      </Modal>
      <Modal open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Delete ${removing?.name}?`} description={deleteNote}>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setRemoving(null)} className={btnLine}>Cancel</button>
          <button type="button" disabled={busy} onClick={() => act(() => pb.del(`${path}/${removing.id}`), `${noun} deleted`)} className={btnDanger}>Delete</button>
        </div>
      </Modal>
    </>
  );
}

export function CafeCustomers() {
  return (
    <Records
      title="Customers" noun="Customer" path="/api/cafe/customers" listKey="customers"
      search={['name', 'company', 'phone', 'email']}
      blank={{ name: '', company: '', phone: '', email: '', address: '', notes: '' }}
      empty="No customers yet. Add one here, or they are added when you save a quotation."
      deleteNote="Their quotations are kept."
      fields={[
        { key: 'name', label: 'Name', required: true },
        { key: 'company', label: 'Company' },
        { key: 'phone', label: 'Phone', input: { type: 'tel' } },
        { key: 'email', label: 'Email', input: { type: 'email' } },
        { key: 'address', label: 'Address' },
        { key: 'notes', label: 'Notes (not shown on quotations)' },
      ]}
      columns={[
        { label: 'Name', show: (r) => <>{r.name}{r.company && <span className="block text-xs text-muted-foreground">{r.company}</span>}</> },
        { label: 'Phone', show: (r) => r.phone },
        { label: 'Email', show: (r) => r.email, cls: 'hidden sm:table-cell' },
        { label: 'Quotations', show: (r) => String(r.quotations), cls: 'hidden sm:table-cell' },
      ]}
    />
  );
}

export function CafeItems() {
  return (
    <Records
      title="Menu" noun="Item" path="/api/cafe/items" listKey="items"
      search={['name', 'category']}
      blank={{ name: '', category: '', price: '' }}
      empty="No items yet. Add what the cafe sells and its price, then pick it when you write a quotation."
      deleteNote="Quotations that already use it do not change."
      fields={[
        { key: 'name', label: 'Item', required: true },
        { key: 'category', label: 'Category' },
        { key: 'price', label: 'Price', required: true, input: { type: 'number', min: 0, step: '0.01' } },
      ]}
      columns={[
        { label: 'Item', show: (r) => r.name },
        { label: 'Category', show: (r) => r.category },
        { label: 'Price', show: (r) => Number(r.price).toLocaleString('en-US'), cls: 'text-right' },
      ]}
    />
  );
}

// ---------- Cafe details ----------

export function CafeDetails() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const canEdit = ['super_admin', 'admin'].includes(user?.role);
  useEffect(() => { pb.get('/api/cafe/settings').then(setForm).catch((e) => setError(e.message)); }, []);
  if (error) return <Empty>{error}</Empty>;
  if (!form) return <Loading />;

  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }));
  const text = (k, label, props = {}) => (
    <Field label={label} required={props.required}><input className={inputCls} aria-label={label} value={form[k] ?? ''} onChange={(e) => set(k, e.target.value)} {...props} /></Field>
  );
  const pickLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const data = await toBase64Image(url, 400);
    URL.revokeObjectURL(url);
    if (data) set('logo', data);
    else toast({ title: 'Could not read this picture', description: 'Use a PNG or JPG file.', variant: 'destructive' });
  };
  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      setForm(await pb.patch('/api/cafe/settings', form));
      toast({ title: 'Cafe details saved', description: 'They appear on every Avelou Cafe quotation.' });
    } catch (err) { toast({ title: 'Not saved', description: err.message, variant: 'destructive' }); } finally { setSaving(false); }
  };

  return (
    <form onSubmit={save}>
      <Helmet><title>Cafe details | Avelou Cafe</title></Helmet>
      {!canEdit && <p className="mb-4 text-sm text-muted-foreground">Only an administrator can change these details.</p>}
      <fieldset disabled={!canEdit} className="space-y-5">
        <Card title="On the quotation">
          <div className="grid gap-4 sm:grid-cols-2">
            {text('name', 'Cafe name', { required: true })}
            {text('tagline', 'Tagline')}
            {text('phone', 'Phone')}
            {text('email', 'Email', { type: 'email' })}
            {text('address', 'Address')}
            {text('website', 'Website')}
            {text('tin', 'TIN')}
            {text('footer', 'Line at the bottom')}
            <Field label="Logo">
              <div className="flex flex-wrap items-center gap-3">
                <img src={form.logo || CAFE_LOGO} alt="Avelou Cafe logo" className="h-14 max-w-[160px] object-contain" />
                <input type="file" accept="image/png,image/jpeg" aria-label="Logo" onChange={pickLogo} className="max-w-full text-sm" />
                {form.logo && <button type="button" onClick={() => set('logo', '')} className="text-sm font-medium text-rose-600 hover:underline">Use the standard logo</button>}
              </div>
            </Field>
            <Field label="Colour"><input type="color" aria-label="Colour" value={form.brand_color} onChange={(e) => set('brand_color', e.target.value)} className="h-10 w-20 rounded-lg border border-border bg-background p-1" /></Field>
            <Field label="What happens next" hint="No payment details here: they go on the invoice." className="sm:col-span-2"><textarea className={textareaCls} rows={4} aria-label="What happens next" value={form.next_steps ?? CAFE_NEXT_STEPS} onChange={(e) => set('next_steps', e.target.value)} /></Field>
          </div>
        </Card>
        <Card title="Starting values for new quotations">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Currency">
              <select className={inputCls} aria-label="Currency" value={form.currency} onChange={(e) => set('currency', e.target.value)}>{CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
            </Field>
            {text('tax_rate', 'VAT / tax (%)', { type: 'number', min: 0, max: 100, step: '0.01' })}
            {text('valid_days', 'Valid for (days)', { type: 'number', min: 1, max: 365, required: true })}
            <Field label="Terms" className="sm:col-span-3"><textarea className={textareaCls} rows={5} aria-label="Terms" value={form.terms ?? ''} onChange={(e) => set('terms', e.target.value)} /></Field>
          </div>
        </Card>
        {canEdit && <button type="submit" disabled={saving} className={btnPrimary}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save details</button>}
      </fieldset>
    </form>
  );
}
