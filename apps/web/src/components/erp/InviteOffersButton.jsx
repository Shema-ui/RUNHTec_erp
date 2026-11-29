import React, { useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import pb from '@/lib/pocketbaseClient';
import { useToast } from '@/hooks/use-toast';
import { btnPrimary } from '@/components/erp/kit';

// Sends the job to everyone who has not answered yet (email and in-app), after asking.
export default function InviteOffersButton({ projectId, onDone }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!window.confirm('Send this job to everyone who has not answered yet? They will get an email and an in-app message.')) return;
    setBusy(true);
    try {
      const r = await pb.post(`/api/offers/${projectId}/invite`);
      toast({ title: 'Invitations sent', description: r.invited ? `${r.invited} team member(s) were told about this job.` : 'Everyone has already answered.' });
      onDone?.();
    } catch (e) {
      toast({ title: 'Could not send invitations', description: e.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };
  return (
    <button type="button" className={btnPrimary} disabled={busy} onClick={go}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Invite service offers
    </button>
  );
}
