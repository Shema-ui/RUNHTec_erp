// Staff view of hire contracts: list, read the full text, countersign, and record notarization.
// Signed contracts are kept and cannot be edited or deleted.
import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import pb from '@/lib/pocketbaseClient';

const input = 'h-9 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring';
const btn = 'h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50';
const card = 'rounded-xl border border-border bg-card p-5 shadow-sm';
const fmt = (d) => (d ? String(d).replace('T', ' ').slice(0, 16) : '-');

export function FleetContracts() {
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  useEffect(() => {
    pb.get('/api/fleet/contracts').then((r) => setRows(r.contracts)).catch((e) => setErr(e.message));
  }, []);
  return (
    <div className="space-y-4">
      {err && <p className="text-sm text-red-700">{err}</p>}
      <p className="text-sm text-muted-foreground">Each motorcycle assignment creates a contract. The rider signs it through their own link, staff countersign, then a notary records the stamp.</p>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full">
          <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
            <tr><th className="px-3 py-2">Rider</th><th className="px-3 py-2">Motorcycle</th><th className="px-3 py-2">Created</th><th className="px-3 py-2">Stage</th><th className="px-3 py-2" /></tr>
          </thead>
          <tbody className="divide-y divide-border text-sm">
            {rows.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2">{c.rider_name}</td>
                <td className="px-3 py-2">{c.registration_no}</td>
                <td className="px-3 py-2">{fmt(c.created)}</td>
                <td className="px-3 py-2">{c.stage}</td>
                <td className="px-3 py-2"><Link className="text-primary underline" to={`/fleet/contracts/${c.id}`}>Open</Link></td>
              </tr>
            ))}
            {rows.length === 0 && !err && <tr><td className="px-3 py-2" colSpan={5}>No contracts yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function FleetContractDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState(null);
  const [notary, setNotary] = useState({ notary_name: '', notary_reg_no: '', notarized_on: new Date().toISOString().slice(0, 10), notary_stamp_file_id: '' });

  const load = () => pb.get(`/api/fleet/contracts/${id}`).then(setData).catch((e) => setMsg({ type: 'error', text: e.message }));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn, ok) => {
    try { await fn(); setMsg({ type: 'ok', text: ok }); await load(); }
    catch (e) { setMsg({ type: 'error', text: e.message }); }
  };

  if (!data) return <p className="text-sm text-muted-foreground">{msg?.text || 'Loading…'}</p>;
  const c = data.contract;
  return (
    <div className="space-y-5">
      <Link className="text-sm text-primary underline" to="/fleet/contracts">Back to contracts</Link>
      {msg && <div className={`rounded-lg border px-3 py-2 text-sm ${msg.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{msg.text}</div>}
      <div className={card}>
        <h2 className="text-lg font-semibold">{c.rider_name} · {c.registration_no}</h2>
        <p className="text-sm">Stage: <strong>{c.stage}</strong></p>
        <p className="text-sm">Integrity check: <strong className={data.integrity === 'intact' ? 'text-emerald-700' : 'text-red-700'}>{data.integrity}</strong></p>
        <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
          <li>Rider signed: {fmt(c.rider_signed_at)} as “{c.rider_signed_name || '-'}” (IP {c.rider_signed_ip || '-'})</li>
          <li>Countersigned: {fmt(c.countersigned_at)} by {c.countersigned_name || '-'}</li>
          <li>Notarized: {c.notarized_on ? `${String(c.notarized_on).slice(0, 10)} by ${c.notary_name} (reg. ${c.notary_reg_no})` : '-'}</li>
        </ul>
      </div>
      <pre className="whitespace-pre-wrap rounded-xl border border-border bg-card p-5 font-sans text-sm leading-relaxed">{c.body}</pre>
      <div className={`${card} space-y-3`}>
        {!c.rider_signed_at && <p className="text-sm text-muted-foreground">Waiting for the rider to sign through their link.</p>}
        {c.rider_signed_at && !c.countersigned_at && (
          <button className={btn} onClick={() => act(() => pb.post(`/api/fleet/contracts/${id}/countersign`, {}), 'Countersigned.')}>Countersign as staff</button>
        )}
        {c.countersigned_at && !c.notarized_on && (
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); act(() => pb.post(`/api/fleet/contracts/${id}/notary`, notary), 'Notarization recorded.'); }}>
            <label className="block space-y-1 text-xs text-muted-foreground">Notary name<input className={input} required value={notary.notary_name} onChange={(e) => setNotary({ ...notary, notary_name: e.target.value })} /></label>
            <label className="block space-y-1 text-xs text-muted-foreground">Notary registration number<input className={input} required value={notary.notary_reg_no} onChange={(e) => setNotary({ ...notary, notary_reg_no: e.target.value })} /></label>
            <label className="block space-y-1 text-xs text-muted-foreground">Date notarized<input className={input} type="date" required value={notary.notarized_on} onChange={(e) => setNotary({ ...notary, notarized_on: e.target.value })} /></label>
            <label className="block space-y-1 text-xs text-muted-foreground">Stamp file id (optional)<input className={input} value={notary.notary_stamp_file_id} onChange={(e) => setNotary({ ...notary, notary_stamp_file_id: e.target.value })} /></label>
            <div className="sm:col-span-2"><button className={btn}>Record notarization</button></div>
          </form>
        )}
      </div>
    </div>
  );
}
