// Approvals queue: project costs, invoices and payments waiting for this person's step.
// Accountant: first step. Super Administrator: final step. Nothing is sent, paid or counted before both.
import React, { useCallback, useEffect, useState } from 'react';
import pb from '@/lib/pocketbaseClient';
import { useToast } from '@/hooks/use-toast';

const STEP_NAME = { accountant: 'Accountant approval', super_admin: 'Final approval (Super Administrator)' };
const amountText = (item) => `${item.currency ? `${item.currency} ` : ''}${Number(item.amount || 0).toLocaleString('en-US')}`;

function History({ item }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    pb.get(`/api/approvals/${item.entity}/${item.id}`).then((d) => { if (live) setData(d); }).catch(() => { if (live) setData({ events: [] }); });
    return () => { live = false; };
  }, [item.entity, item.id]);
  if (!data) return <p className="text-xs text-muted-foreground">Loading history…</p>;
  return (
    <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
      {data.events.map((e, i) => (
        <li key={i}>
          <span className="font-medium text-foreground">{e.event === 'submitted' ? 'Submitted' : e.event === 'approved' ? `Approved (${e.step === 'super_admin' ? 'final' : 'accountant'})` : e.event === 'rejected' ? 'Returned' : 'Changed'}</span>
          {' by '}{e.actor_name || 'System'}{' · '}{String(e.created).slice(0, 16)}{e.note ? ` · ${e.note}` : ''}
        </li>
      ))}
    </ul>
  );
}

function Row({ item, onDone }) {
  const { toast } = useToast();
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const decide = async (decision) => {
    if (decision === 'reject' && note.trim().length < 3) { toast({ title: 'Say why you are returning it', variant: 'destructive' }); return; }
    setBusy(true);
    try {
      await pb.post(`/api/approvals/${item.entity}/${item.id}/decide`, { decision: decision === 'reject' ? 'reject' : 'approve', note: note.trim() });
      toast({ title: decision === 'reject' ? 'Returned' : 'Approved' });
      onDone();
    } catch (err) {
      toast({ title: 'Could not save', description: err?.message || 'Try again.', variant: 'destructive' });
    } finally { setBusy(false); }
  };

  return (
    <li className="rounded-2xl border border-border bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{item.label}</p>
          <p className="font-semibold text-foreground">{item.ref}</p>
          <p className="text-sm text-muted-foreground">{amountText(item)}{item.submitted_by ? ` · submitted by ${item.submitted_by}` : ''}</p>
          <p className="mt-1 text-xs font-medium text-[#881946]">Waiting for: {STEP_NAME[item.next] || item.next}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => decide('approve')} className="rounded-xl bg-[#881946] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Approve</button>
          <button type="button" disabled={busy} onClick={() => setOpen((v) => !v)} className="rounded-xl border border-border px-4 py-2 text-sm font-medium">Return…</button>
          <button type="button" onClick={() => setShowHistory((v) => !v)} className="rounded-xl px-3 py-2 text-sm text-muted-foreground hover:text-foreground">History</button>
        </div>
      </div>
      {open && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why is it being returned?" aria-label="Reason for returning" className="min-w-0 flex-1 rounded-xl border border-border px-3 py-2 text-sm" />
          <button type="button" disabled={busy} onClick={() => decide('reject')} className="rounded-xl bg-slate-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Send back</button>
        </div>
      )}
      {showHistory && <History item={item} />}
    </li>
  );
}

export default function ApprovalsPage() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    pb.get('/api/approvals/queue').then((d) => setItems(d.items || [])).catch((err) => { setItems([]); setError(err?.message || 'Could not load approvals.'); });
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      <header>
        <h1 className="text-2xl font-semibold text-foreground">Approvals</h1>
        <p className="text-sm text-muted-foreground">Project costs, invoices and payments. Nothing is sent, paid or counted until the accountant and the Super Administrator have both approved it.</p>
      </header>
      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {items === null ? <p className="text-sm text-muted-foreground">Loading…</p> : items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nothing is waiting for you.</p>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => <Row key={`${item.entity}:${item.id}`} item={item} onDone={load} />)}
        </ul>
      )}
    </div>
  );
}
