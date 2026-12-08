import React, { useEffect, useState } from 'react';
import { formatMoney } from '@/lib/money';
import { Mail, Loader2, Send, CheckCircle2, MessageCircle } from 'lucide-react';
import pb from '@/lib/pocketbaseClient';
import { useToast } from '@/hooks/use-toast';
import { Modal, Field, inputCls, textareaCls, btnPrimary, btnLine } from '@/components/erp/kit';

// Email a quotation or invoice (PDF attached) from the company email.
// The message always starts "Dear RUNHTec Customer," (the server makes sure).
// The standard wording is edited in Settings → Email.

const when = (v) => {
  if (!v) return '';
  const d = new Date(String(v).replace(' ', 'T') + (String(v).includes('Z') ? '' : 'Z'));
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// Show the document in the client's app (no email).
async function shareToApp(toast, type, id, number) {
  const r = await pb.post('/api/doc-email/share', { type, id });
  toast({ title: 'Sent to the client app', description: r.hasAppUser ? number : `${number}: this client has no app account yet. They will see it once they have one.` });
  return r;
}

export function EmailedNote({ doc }) {
  if (!doc?.emailed_at && !doc?.shared_at) return null;
  return (
    <>
    {doc.shared_at && (
      <div className="no-print mx-auto mt-3 flex max-w-5xl items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
        <CheckCircle2 className="h-4 w-4 shrink-0" /> Sent to the client app · {when(doc.shared_at)}
      </div>
    )}
    {doc.emailed_at && (
    <div className="no-print mx-auto mt-3 flex max-w-5xl items-center gap-2 rounded-xl bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
      <CheckCircle2 className="h-4 w-4 shrink-0" /> Emailed to <b className="font-semibold">{doc.emailed_to}</b> · {when(doc.emailed_at)}
    </div>
    )}
    </>
  );
}

export function EmailDocButton({ onClick }) {
  return (
    <button onClick={onClick} className="flex items-center gap-1.5 rounded-lg border border-[#881946] px-3 py-1.5 text-sm font-semibold text-[#881946] hover:bg-blue-50">
      <Mail className="h-4 w-4" /> Email
    </button>
  );
}

export function EmailDocDialog({ open, onClose, type, id, number, makePdf, onSent, alsoApp = false }) {
  const { toast } = useToast();
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!open) return;
    setF(null); setErr('');
    pb.get(`/api/doc-email/prepare?type=${type}&id=${encodeURIComponent(id)}`)
      .then((p) => setF({ to: p.to || '', cc: '', subject: p.subject, body: p.body, enabled: p.enabled, emailed_at: p.emailed_at, emailed_to: p.emailed_to, summary: p.summary || null }))
      .catch((e) => setErr(e.message));
  }, [open, type, id]);
  if (!open) return null;
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }));
  const send = async () => {
    setErr('');
    if (!f.to.trim()) { setErr('Add at least one email address.'); return; }
    setBusy(true);
    try {
      const pdf = await makePdf();
      const r = await pb.post('/api/doc-email/send', { type, id, to: f.to, cc: f.cc, subject: f.subject, body: f.body, pdf });
      toast({ title: 'Email sent', description: `${number} sent to ${r.to}` });
      if (alsoApp) await shareToApp(toast, type, id, number).catch((e) => toast({ title: 'Emailed, but not sent to the app', description: e.message, variant: 'destructive' }));
      onSent?.(r); onClose();
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const label = type === 'invoice' ? 'invoice' : 'quotation';
  return (
    <Modal open onClose={onClose} wide title={`Email ${label} ${number || ''}`} description="Sent from the company email with the PDF attached. Replies come back to the company inbox.">
      {!f ? (
        <div className="flex justify-center py-10">{err ? <p className="text-sm text-rose-700">{err}</p> : <Loader2 className="h-6 w-6 animate-spin text-primary" />}</div>
      ) : (
        <div className="space-y-4">
          {!f.enabled && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Email is not set up yet. The Super Admin can switch it on in Settings → Email.</p>}
          {f.emailed_at && <p className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">Already emailed to {f.emailed_to} on {when(f.emailed_at)}. Sending again is fine.</p>}
          <Field label="To (separate several addresses with commas)"><input className={inputCls} type="email" multiple value={f.to} onChange={set('to')} placeholder="client@example.com" /></Field>
          <Field label="CC (optional)"><input className={inputCls} type="email" multiple value={f.cc} onChange={set('cc')} placeholder="manager@example.com" /></Field>
          {f.summary && (
            <div className="rounded-xl border border-border bg-secondary/40 p-3 text-sm">
              <div className="mb-2 font-semibold">Payment so far</div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div><div className="text-xs text-muted-foreground">Invoice total</div><div className="font-semibold">{formatMoney(f.summary.total, f.summary.currency)}</div></div>
                <div><div className="text-xs text-muted-foreground">Paid</div><div className="font-semibold text-emerald-700">{formatMoney(f.summary.paid, f.summary.currency)}</div></div>
                <div><div className="text-xs text-muted-foreground">Remaining</div><div className="font-semibold text-rose-700">{formatMoney(f.summary.balance, f.summary.currency)}</div></div>
              </div>
            </div>
          )}
          <Field label="Subject"><input className={inputCls} value={f.subject} onChange={set('subject')} /></Field>
          <Field label="Message"><textarea className={textareaCls} rows={12} value={f.body} onChange={set('body')} /></Field>
          <p className="text-xs text-muted-foreground">Attached: {number || label}.pdf, the same client copy as “Download PDF” (no buying prices). The message always starts “Dear RUNHTec Customer,”.</p>
          {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>}
          <div className="flex justify-end gap-2">
            <button className={btnLine} onClick={onClose}>Cancel</button>
            <button className={btnPrimary} onClick={send} disabled={busy || !f.enabled}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {busy ? 'Preparing PDF…' : alsoApp ? 'Send email and to app' : 'Send email'}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ── Send by WhatsApp ───────────────────────────────────────────────────────────
// WhatsApp can't be sent from here by itself without a paid WhatsApp service, so the
// PDF and the message are handed to WhatsApp and the person taps Send there. On a phone
// that opens the share sheet with the PDF attached; on a computer the PDF is downloaded
// and the WhatsApp chat opens with the message ready.
function fileFromBase64(b64, name) {
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new File([bytes], name, { type: 'application/pdf' });
}
function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = file.name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
}

export function WhatsAppDocDialog({ open, onClose, type, id, number, makePdf, onSent }) {
  const { toast } = useToast();
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [downloaded, setDownloaded] = useState(false);
  useEffect(() => {
    if (!open) return;
    setLoaded(false); setErr(''); setDownloaded(false); setBusy(false);
    pb.get(`/api/doc-email/prepare?type=${type}&id=${encodeURIComponent(id)}`)
      .then((p) => { setPhone(String(p.phone || '').replace(/[^\d+]/g, '')); setMessage(p.body || ''); setLoaded(true); })
      .catch((e) => { setErr(e.message); setLoaded(true); });
  }, [open, type, id]);
  if (!open) return null;

  const digits = phone.replace(/\D/g, '');
  const markSent = async () => {
    try {
      const r = await pb.post('/api/doc-email/whatsapp-sent', { type, id, phone: digits });
      toast({ title: 'Marked as sent', description: `${number || type} was sent on WhatsApp.` });
      onSent?.(r); onClose();
    } catch (e) { setErr(e.message); }
  };
  const send = async () => {
    setErr('');
    if (digits.length < 9) { setErr('Add the client’s WhatsApp number, with its country code.'); return; }
    setBusy(true);
    try {
      const b64 = await makePdf();
      const name = `${String(number || type).replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`;
      const file = fileFromBase64(b64, name);
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text: message, title: number || name });
          await markSent();
        } catch (e) { if (e?.name !== 'AbortError') setErr('Could not open the share menu. Try again, or use a computer.'); }
      } else {
        downloadFile(file);
        window.open(`https://wa.me/${digits}?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
        setDownloaded(true);
      }
    } catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const label = type === 'invoice' ? 'invoice' : 'quotation';
  return (
    <Modal open onClose={onClose} wide title={`Send ${label} ${number || ''} on WhatsApp`} description="The PDF and the message open in WhatsApp. You tap Send there.">
      {!loaded ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : (
        <div className="space-y-4">
          <Field label="WhatsApp number (with country code)"><input className={inputCls} type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+250 788 123 456" /></Field>
          <Field label="Message"><textarea className={textareaCls} rows={9} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
          <p className="text-xs text-muted-foreground">Attached: {number || label}.pdf, the same client copy as “Download PDF” (no buying prices).</p>
          {downloaded && (
            <div className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">
              The PDF has been downloaded and WhatsApp is open. Attach the PDF in WhatsApp, tap Send, then come back here and tap <b>I’ve sent it</b>.
            </div>
          )}
          {err && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button className={btnLine} onClick={onClose}>Cancel</button>
            {downloaded
              ? <button className={btnPrimary} onClick={markSent}><CheckCircle2 className="h-4 w-4" /> I’ve sent it</button>
              : <button className={btnPrimary} onClick={send} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />} {busy ? 'Preparing PDF…' : 'Open WhatsApp'}</button>}
          </div>
        </div>
      )}
    </Modal>
  );
}

// The Send button: choose Email or WhatsApp, then send.
export function SendDocChooser({ type, id, number, makePdf, onSent, startWithEmail = false, startWithChooser = false }) {
  const [chooser, setChooser] = useState(startWithChooser);
  useEffect(() => { if (startWithChooser) setChooser(true); }, [startWithChooser]);
  const [emailOpen, setEmailOpen] = useState(startWithEmail);
  useEffect(() => { if (startWithEmail) setEmailOpen(true); }, [startWithEmail]);
  const [waOpen, setWaOpen] = useState(false);
  const [alsoApp, setAlsoApp] = useState(false);
  const { toast } = useToast();
  const sendToApp = async () => {
    setChooser(false);
    try { onSent?.(await shareToApp(toast, type, id, number)); }
    catch (e) { toast({ title: 'Not sent to the app', description: e.message, variant: 'destructive' }); }
  };
  const label = type === 'invoice' ? 'invoice' : 'quotation';
  const common = { type, id, number, makePdf, onSent };
  return (
    <>
      <button onClick={() => setChooser(true)} className="flex items-center gap-1.5 rounded-lg border border-[#881946] px-3 py-1.5 text-sm font-semibold text-[#881946] hover:bg-blue-50">
        <Send className="h-4 w-4" /> Send
      </button>
      {chooser && (
        <Modal open onClose={() => setChooser(false)} title={`Send ${label} ${number || ''}`} description="How do you want to send it?">
          <div className="grid gap-3 sm:grid-cols-2">
            <button type="button" onClick={() => { setChooser(false); setAlsoApp(true); setEmailOpen(true); }} className="rounded-xl border border-[#881946] p-4 text-left hover:bg-blue-50 sm:col-span-2">
              <span className="flex items-center gap-2 font-semibold"><Send className="h-5 w-5 text-[#881946]" /> Send to all: app and email</span>
              <span className="mt-1 block text-sm text-muted-foreground">You check the email first. Nothing goes until you tap Send.</span>
            </button>
            <button type="button" onClick={sendToApp} className="rounded-xl border border-border p-4 text-left hover:border-[#881946] hover:bg-blue-50 sm:col-span-2">
              <span className="flex items-center gap-2 font-semibold"><Send className="h-5 w-5 text-[#881946]" /> To the app only</span>
              <span className="mt-1 block text-sm text-muted-foreground">Appears on the client’s page and notifies them in the app. No email.</span>
            </button>
            <button type="button" onClick={() => { setChooser(false); setAlsoApp(false); setEmailOpen(true); }} className="rounded-xl border border-border p-4 text-left hover:border-[#881946] hover:bg-blue-50">
              <span className="flex items-center gap-2 font-semibold"><Mail className="h-5 w-5 text-[#881946]" /> By email</span>
              <span className="mt-1 block text-sm text-muted-foreground">Sent straight from the company email, with the PDF attached. You check the message, then tap Send.</span>
            </button>
            <button type="button" onClick={() => { setChooser(false); setWaOpen(true); }} className="rounded-xl border border-border p-4 text-left hover:border-[#25D366] hover:bg-emerald-50">
              <span className="flex items-center gap-2 font-semibold"><MessageCircle className="h-5 w-5 text-[#25D366]" /> By WhatsApp</span>
              <span className="mt-1 block text-sm text-muted-foreground">Opens WhatsApp with the PDF and the message ready. You tap Send in WhatsApp.</span>
            </button>
          </div>
        </Modal>
      )}
      <EmailDocDialog open={emailOpen} onClose={() => setEmailOpen(false)} alsoApp={alsoApp} {...common} />
      <WhatsAppDocDialog open={waOpen} onClose={() => setWaOpen(false)} {...common} />
    </>
  );
}
