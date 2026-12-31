// Avelou Cafe helpers shared by its pages. The server works out the saved totals (apps/server/src/cafe/quote.js);
// quoteTotals only previews them while typing, so keep the two the same.
export const CAFE_LOGO = '/avelou-logo.png'; // used unless another logo is uploaded in Cafe details
export const CAFE_BRAND = '#5A1420';

// "What happens next" on the quotation, as RUNHTec's has, until other wording is saved in Cafe details.
export const CAFE_NEXT_STEPS = `1. Review this quotation. If anything needs to change, we will gladly adjust it.
2. To approve it, reply to our message or call us.
3. Once approved, we will send your invoice with the payment details.`;

export const CAFE_STATUSES = {
  draft: { label: 'Draft', cls: 'bg-slate-100 text-slate-600' },
  sent: { label: 'Sent', cls: 'bg-blue-50 text-blue-700' },
  accepted: { label: 'Accepted', cls: 'bg-emerald-50 text-emerald-700' },
  declined: { label: 'Declined', cls: 'bg-rose-50 text-rose-700' },
  expired: { label: 'Expired', cls: 'bg-amber-50 text-amber-700' },
};

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const lineAmount = (i) => round2((Number(i.quantity) || 0) * (Number(i.unit_price) || 0));

export function quoteTotals(items, discount, rate) {
  const subtotal = round2(items.reduce((s, i) => s + (i.description.trim() ? lineAmount(i) : 0), 0));
  const off = Number(discount) || 0;
  const tax = round2(((subtotal - off) * (Number(rate) || 0)) / 100);
  return { subtotal, tax, total: round2(subtotal - off + tax) };
}
