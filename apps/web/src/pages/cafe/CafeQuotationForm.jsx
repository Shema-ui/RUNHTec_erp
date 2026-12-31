// New or edited Avelou Cafe quotation.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { Loader2, Plus, Save, Trash2 } from 'lucide-react';
import pb from '@/lib/pocketbaseClient';
import { useToast } from '@/hooks/use-toast';
import { formatMoney, CURRENCIES } from '@/lib/money';
import { lineAmount, quoteTotals } from '@/lib/cafe';
import { BackLink, Card, Empty, Field, Loading, inputCls, textareaCls, btnPrimary, btnLine, todayISO } from '@/components/erp/kit';

const line = (i = {}) => ({ key: crypto.randomUUID(), description: '', quantity: 1, unit_price: '', ...i });
const NEW = { customer: '', bill_to_name: '', bill_to_company: '', bill_to_phone: '', bill_to_email: '', bill_to_address: '', event_date: '', guests: '', discount_amount: 0, notes: '' };

export default function CafeQuotationForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [form, setForm] = useState(null);
  const [items, setItems] = useState([line()]);
  const [menu, setMenu] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      pb.get('/api/cafe/customers'), pb.get('/api/cafe/items'),
      id ? pb.get(`/api/cafe/quotations/${id}`) : pb.get('/api/cafe/settings'),
    ]).then(([c, m, r]) => {
      setCustomers(c.customers);
      setMenu(m.items);
      if (id) {
        setForm({ ...r, customer: r.customer || '' });
        setItems(r.items.map(line));
      } else {
        setForm({ ...NEW, currency: r.currency, tax_rate: r.tax_rate, terms: r.terms || '', valid_until: todayISO(r.valid_days) });
      }
    }).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <Empty>{error}</Empty>;
  if (!form) return <Loading />;

  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }));
  const pickCustomer = (cid) => {
    const c = customers.find((x) => x.id === cid);
    setForm((p) => ({
      ...p, customer: cid, bill_to_name: c?.name || '', bill_to_company: c?.company || '', bill_to_phone: c?.phone || '', bill_to_email: c?.email || '', bill_to_address: c?.address || '',
    }));
  };
  const setLine = (key, change) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)));
  // Choosing a menu item by name fills in its price.
  const describe = (key, description) => {
    const m = menu.find((x) => x.name.toLowerCase() === description.trim().toLowerCase());
    setLine(key, m ? { description, unit_price: m.price } : { description });
  };
  const sums = quoteTotals(items, form.discount_amount, form.tax_rate);
  const money = (n) => formatMoney(n, form.currency);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { ...form, items };
      const q = id ? await pb.patch(`/api/cafe/quotations/${id}`, body) : await pb.post('/api/cafe/quotations', body);
      toast({ title: id ? 'Quotation updated' : 'Quotation created', description: q.number });
      navigate(`/cafe/quotations/${q.id}`);
    } catch (err) {
      toast({ title: 'Not saved', description: err.message, variant: 'destructive' });
      setSaving(false);
    }
  };
  const input = (k, label, props = {}, className = '') => (
    <Field label={label} required={props.required} className={className}><input className={inputCls} aria-label={label} value={form[k] ?? ''} onChange={(e) => set(k, e.target.value)} {...props} /></Field>
  );
  const title = id ? `Edit ${form.number}` : 'New quotation';

  return (
    <form onSubmit={save} className="space-y-5">
      <Helmet><title>{title} | Avelou Cafe</title></Helmet>
      <div className="flex flex-wrap items-center gap-3">
        <BackLink to={id ? `/cafe/quotations/${id}` : '/cafe'} />
        <h2 className="font-display text-lg font-bold text-foreground">{title}</h2>
      </div>

      <Card title="Customer">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Saved customer" className="sm:col-span-2" hint={form.customer ? undefined : 'A new customer is saved to the cafe’s customer list with this quotation.'}>
            <select className={inputCls} aria-label="Saved customer" value={form.customer} onChange={(e) => pickCustomer(e.target.value)}>
              <option value="">New customer</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{[c.name, c.company, c.phone].filter(Boolean).join(' · ')}</option>)}
            </select>
          </Field>
          {input('bill_to_name', 'Name', { required: true })}
          {input('bill_to_company', 'Company')}
          {input('bill_to_phone', 'Phone', { type: 'tel' })}
          {input('bill_to_email', 'Email', { type: 'email' })}
          {input('bill_to_address', 'Address', {}, 'sm:col-span-2')}
        </div>
      </Card>

      <Card title="Details">
        <div className="grid gap-4 sm:grid-cols-4">
          {input('valid_until', 'Valid until', { type: 'date' })}
          {input('event_date', 'Event date (optional)', { type: 'date' })}
          {input('guests', 'Guests (optional)', { type: 'number', min: 1 })}
          <Field label="Currency">
            <select className={inputCls} aria-label="Currency" value={form.currency} onChange={(e) => set('currency', e.target.value)}>{CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.value}</option>)}</select>
          </Field>
        </div>
      </Card>

      <Card title="Items">
        <datalist id="cafe-menu">{menu.map((m) => <option key={m.id} value={m.name}>{money(m.price)}</option>)}</datalist>
        <div className="space-y-3">
          {items.map((i, n) => (
            <div key={i.key} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 border-b border-border pb-3 sm:grid-cols-[1fr_90px_140px_140px_auto]">
              <Field label="Item" className="col-span-3 sm:col-span-1"><input className={inputCls} list="cafe-menu" aria-label={`Item ${n + 1}`} placeholder="Type, or pick from the menu" value={i.description} onChange={(e) => describe(i.key, e.target.value)} /></Field>
              <Field label="Qty"><input className={`${inputCls} text-right`} type="number" min="0" step="0.01" aria-label={`Quantity ${n + 1}`} value={i.quantity} onChange={(e) => setLine(i.key, { quantity: e.target.value })} /></Field>
              <Field label="Price"><input className={`${inputCls} text-right`} type="number" min="0" step="0.01" aria-label={`Price ${n + 1}`} value={i.unit_price} onChange={(e) => setLine(i.key, { unit_price: e.target.value })} /></Field>
              <p className="col-span-2 self-center text-right text-sm font-medium sm:col-span-1 sm:pt-4">{money(lineAmount(i))}</p>
              <button type="button" aria-label={`Remove item ${n + 1}`} disabled={items.length === 1} onClick={() => setItems(items.filter((x) => x.key !== i.key))} className="flex h-10 items-center rounded-lg px-2 text-muted-foreground hover:text-rose-600 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setItems([...items, line()])} className={`${btnLine} mt-3`}><Plus className="h-4 w-4" /> Add item</button>

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <div className="grid grid-cols-2 content-start gap-4">
            {input('discount_amount', 'Discount', { type: 'number', min: 0, step: '0.01' })}
            {input('tax_rate', 'VAT / tax (%)', { type: 'number', min: 0, max: 100, step: '0.01' })}
          </div>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd>{money(sums.subtotal)}</dd></div>
            {Number(form.discount_amount) > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discount</dt><dd>-{money(form.discount_amount)}</dd></div>}
            {Number(form.tax_rate) > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Tax ({form.tax_rate}%)</dt><dd>{money(sums.tax)}</dd></div>}
            <div className="flex justify-between border-t border-border pt-2 text-base font-bold"><dt>Total</dt><dd>{money(sums.total)}</dd></div>
          </dl>
        </div>
      </Card>

      <Card title="Notes and terms">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Notes for the customer"><textarea className={textareaCls} rows={4} aria-label="Notes for the customer" value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
          <Field label="Terms"><textarea className={textareaCls} rows={4} aria-label="Terms" value={form.terms ?? ''} onChange={(e) => set('terms', e.target.value)} /></Field>
        </div>
      </Card>

      <button type="submit" disabled={saving} className={btnPrimary}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save quotation</button>
    </form>
  );
}
