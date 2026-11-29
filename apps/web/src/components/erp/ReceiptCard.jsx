import React, { useEffect, useState } from 'react';
import pb from '@/lib/pocketbaseClient';
import { useToast } from '@/hooks/use-toast';
import { Card, btnPrimary, btnLine } from '@/components/erp/kit';
import { formatMoney } from '@/lib/money';
import { Mail, MessageCircle, CheckCircle2 } from 'lucide-react';

// Shown on a project once every invoice on it is paid. Nothing is sent until staff press a button.
// WhatsApp opens a ready message for staff to send.
export default function ReceiptCard({ projectId }) {
  const { toast } = useToast();
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => pb.get(`/api/receipts/project/${projectId}`).then(setR).catch(() => setR(null));
  useEffect(() => { if (projectId) load(); }, [projectId]);

  if (!r?.fullyPaid) return null;

  const sentWhen = r.emailed_at
    ? new Date(String(r.emailed_at).replace(' ', 'T') + (String(r.emailed_at).includes('Z') ? '' : 'Z')).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';

  const emailIt = async () => {
    setBusy(true);
    try {
      const x = await pb.post(`/api/receipts/project/${projectId}/send`);
      toast({ title: 'Receipt emailed', description: x.to });
      await load();
    } catch (e) {
      toast({ title: 'Receipt not sent', description: e.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };

  const openWhatsapp = () => {
    if (!r.whatsapp) return toast({ title: 'No WhatsApp number', description: 'Add a phone number to the client contact first.', variant: 'destructive' });
    window.open(r.whatsapp, '_blank', 'noopener');
  };

  return (
    <Card title="Payment receipt">
      <p className="text-sm">Project fully paid: <strong>{formatMoney(r.paid, r.currency)}</strong> received.</p>
      {r.emailed_at ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-blue-900"><CheckCircle2 className="h-4 w-4" /> Emailed to {r.emailed_to} · {sentWhen}</p>
      ) : (
        <p className="mt-2 text-sm font-medium">{r.to ? `Do you want to send the payment receipt to ${r.to} now?` : 'Do you want to send the payment receipt? There is no client email on file, so use WhatsApp.'}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {r.email_enabled && r.to && (
          <button type="button" className={btnPrimary} disabled={busy} onClick={emailIt}><Mail className="h-4 w-4" /> {r.emailed_at ? 'Email again' : 'Yes, email the receipt'}</button>
        )}
        <button type="button" className={btnLine} onClick={openWhatsapp}><MessageCircle className="h-4 w-4" /> {r.emailed_at ? 'Send on WhatsApp' : 'Send on WhatsApp instead'}</button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">WhatsApp opens with the receipt text ready. Press send in WhatsApp to deliver it.</p>
    </Card>
  );
}
