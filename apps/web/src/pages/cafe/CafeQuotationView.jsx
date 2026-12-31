// One Avelou Cafe quotation, shown exactly as the customer receives it, with PDF and print.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { Download, Edit2, Loader2, Printer } from 'lucide-react';
import pb from '@/lib/pocketbaseClient';
import { useToast } from '@/hooks/use-toast';
import { formatMoney } from '@/lib/money';
import { savePdf } from '@/lib/pdfExport';
import { CAFE_LOGO, CAFE_NEXT_STEPS, CAFE_STATUSES } from '@/lib/cafe';
import InvoicePrintSheet from '@/components/erp/InvoicePrintSheet';
import { BackLink, Empty, Loading, Modal, Pill, btnDanger, btnLine, btnPrimary, fmtDate } from '@/components/erp/kit';

const PRINT_STYLE = `
@media print {
  body * { visibility: hidden !important; }
  #cafe-quote, #cafe-quote * { visibility: visible !important; }
  #cafe-quote { position: absolute !important; left: 0 !important; top: 0 !important; width: 210mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @page { size: A4; margin: 0; }
}
`;

export default function CafeQuotationView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [quote, setQuote] = useState(null);
  const [cafe, setCafe] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    Promise.all([pb.get(`/api/cafe/quotations/${id}`), pb.get('/api/cafe/settings')])
      .then(([q, s]) => { setQuote(q); setCafe(s); }).catch((e) => setError(e.message));
  }, [id]);
  if (error) return <Empty>{error}</Empty>;
  if (!quote || !cafe) return <Loading />;

  const run = async (name, fn) => {
    setBusy(name);
    try { await fn(); } catch (e) { toast({ title: 'That did not work', description: e.message, variant: 'destructive' }); } finally { setBusy(''); }
  };
  const setStatus = (status) => run('status', async () => setQuote(await pb.patch(`/api/cafe/quotations/${id}/status`, { status })));
  const remove = () => run('delete', async () => { await pb.del(`/api/cafe/quotations/${id}`); navigate('/cafe'); });
  const download = () => run('pdf', () => savePdf(document.getElementById('cafe-quote'), `${quote.number}.pdf`));

  const cfg = {
    company_tagline: cafe.tagline, company_address: cafe.address, company_phone: cafe.phone, company_email: cafe.email,
    company_website: cafe.website, company_registration_number: cafe.tin, invoice_footer_text: cafe.footer,
    quote_next_steps: cafe.next_steps || CAFE_NEXT_STEPS,
  };
  const details = [quote.event_date && ['Event date', fmtDate(quote.event_date)], quote.guests && ['Guests', quote.guests]].filter(Boolean);

  return (
    <div className="space-y-5">
      <style>{PRINT_STYLE}</style>
      <Helmet><title>{quote.number} | Avelou Cafe</title></Helmet>
      <div className="flex flex-wrap items-center gap-2">
        <BackLink to="/cafe" />
        <Pill info={CAFE_STATUSES[quote.status]} />
        <select aria-label="Status" disabled={Boolean(busy)} value={quote.status} onChange={(e) => setStatus(e.target.value)} className="h-10 rounded-lg border border-border bg-background px-3 text-sm">
          {Object.entries(CAFE_STATUSES).map(([k, s]) => <option key={k} value={k} disabled={k === 'expired'} hidden={k === 'expired'}>{s.label}</option>)}
        </select>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {quote.status === 'draft' && <button type="button" onClick={() => setConfirming(true)} className={btnDanger}>Delete</button>}
          <Link to={`/cafe/quotations/${id}/edit`} className={btnLine}><Edit2 className="h-4 w-4" /> Edit</Link>
          <button type="button" onClick={() => window.print()} className={btnLine}><Printer className="h-4 w-4" /> Print</button>
          <button type="button" onClick={download} disabled={Boolean(busy)} className={btnPrimary}>{busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download PDF</button>
        </div>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-border bg-white shadow-sm">
        <div id="cafe-quote" className="mx-auto w-[794px]">
          <InvoicePrintSheet
            kind="quote" inv={quote} cfg={cfg} items={quote.items} currency={quote.currency} companyName={cafe.name} logoSrc={cafe.logo || CAFE_LOGO}
            fmt={formatMoney} accent={cafe.brand_color} details={details} hideZeroTax
          />
        </div>
      </div>
      <Modal open={confirming} onClose={() => setConfirming(false)} title={`Delete ${quote.number}?`} description="This cannot be undone.">
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setConfirming(false)} className={btnLine}>Cancel</button>
          <button type="button" onClick={remove} disabled={Boolean(busy)} className={btnDanger}>Delete</button>
        </div>
      </Modal>
    </div>
  );
}
