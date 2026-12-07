// Public rider page, opened from a private link (/rider/<token>). Shows the rider's contracts, balance and payments.
// The rider can sign a contract by typing their full name. No account or password is needed.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import pb from '@/lib/pocketbaseClient';

const rwf = (n) => `RWF ${Number(n || 0).toLocaleString('en-US')}`;
const d = (x) => String(x || '').slice(0, 10);
const card = 'rounded-xl border border-border bg-card p-5 shadow-sm';
const input = 'h-10 w-full rounded-lg border border-border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

export default function RiderPortalPage() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [signing, setSigning] = useState(null); // contract id being signed
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [notice, setNotice] = useState('');

  const load = () => fetch(`${pb.apiUrl}/api/rider-portal/${encodeURIComponent(token)}`)
    .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.message || 'Could not load your page.'); return j; })
    .then(setData)
    .catch((e) => setErr(e.message));

  useEffect(() => { load(); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const sign = async (id) => {
    setNotice('');
    try {
      const r = await fetch(`${pb.apiUrl}/api/rider-portal/${encodeURIComponent(token)}/contracts/${id}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, agree }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.message || 'Could not sign. Please try again.');
      setSigning(null); setName(''); setAgree(false);
      setNotice('Thank you. Your signature has been recorded.');
      load();
    } catch (e) { setNotice(e.message); }
  };

  if (err) return <Shell><div className={card}><p className="text-sm text-red-700">{err}</p></div></Shell>;
  if (!data) return <Shell><p className="text-sm text-muted-foreground">Loading…</p></Shell>;

  const m = data.motorcycle;
  return (
    <Shell>
      <div className={card}>
        <p className="text-sm text-muted-foreground">Hello</p>
        <h1 className="text-xl font-semibold">{data.rider.full_name}</h1>
        {m ? <p className="text-sm">Motorcycle: {m.make} {m.model} ({m.registration_no}) · {rwf(m.daily_rate)} a day, no charge on Sundays</p> : <p className="text-sm text-muted-foreground">No motorcycle assigned right now.</p>}
        <p className="mt-3 text-base">Balance: <strong>{data.balance > 0 ? `${rwf(data.balance)} owed` : data.balance < 0 ? `${rwf(-data.balance)} credit` : 'Settled'}</strong></p>
      </div>
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</div>}

      <section className="space-y-3">
        <h2 className="font-semibold">Your contracts</h2>
        {data.contracts.length === 0 && <p className="text-sm text-muted-foreground">No contracts yet.</p>}
        {data.contracts.map((c) => (
          <div key={c.id} className={`${card} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>Stage: <strong>{c.stage}</strong></span>
              <span className={c.integrity === 'intact' ? 'text-emerald-700' : 'text-red-700'}>{c.integrity === 'intact' ? 'Record intact' : c.integrity}</span>
            </div>
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/40 p-4 font-sans text-sm leading-relaxed">{c.body}</pre>
            {c.rider_signed_at && <p className="text-xs text-muted-foreground">You signed on {d(c.rider_signed_at)}.{c.countersigned_at ? ' Staff countersigned.' : ''}{c.notarized_on ? ` Notarized on ${d(c.notarized_on)} by ${c.notary_name}.` : ''}</p>}
            {c.can_sign && signing !== c.id && (
              <button className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground" onClick={() => setSigning(c.id)}>Sign this contract</button>
            )}
            {c.can_sign && signing === c.id && (
              <div className="space-y-3">
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I have read this contract and agree to it.</label>
                <label className="block space-y-1 text-sm">Type your full name exactly as it is registered
                  <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder={data.rider.full_name} />
                </label>
                <div className="flex gap-2">
                  <button className="h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50" disabled={!agree || !name.trim()} onClick={() => sign(c.id)}>Sign</button>
                  <button className="h-10 rounded-lg border border-border px-4 text-sm" onClick={() => setSigning(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </section>

      <section className={`${card} space-y-2`}>
        <h2 className="font-semibold">Recent charges</h2>
        {data.charges.length === 0 && <p className="text-sm text-muted-foreground">No charges yet.</p>}
        <ul className="divide-y divide-border text-sm">
          {data.charges.map((c) => (
            <li key={c.period_start} className="flex justify-between py-2">
              <span>{d(c.period_start)}</span>
              <span>{rwf(c.amount)} · paid {rwf(c.paid)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className={`${card} space-y-2`}>
        <h2 className="font-semibold">Recent payments</h2>
        {data.payments.length === 0 && <p className="text-sm text-muted-foreground">No payments yet.</p>}
        <ul className="divide-y divide-border text-sm">
          {data.payments.map((p, i) => (
            <li key={i} className="flex justify-between py-2">
              <span>{d(p.paid_on)} · {String(p.method).replace('_', ' ')}{p.reference ? ` · ${p.reference}` : ''}</span>
              <span>{rwf(p.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl space-y-5 p-4 sm:p-6">
        <header className="text-sm font-semibold text-muted-foreground">RUNHTec Contractors · Motorcycle hire</header>
        {children}
      </div>
    </div>
  );
}
