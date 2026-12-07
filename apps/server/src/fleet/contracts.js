// Contract text, tamper-evidence hash, and private portal links for riders.
const crypto = require('crypto');

const sha256 = (text) => crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');

// The text the rider and staff sign. A lawyer should review this template before real use.
function buildContractBody({ rider, motorcycle, startDate, dailyRate }) {
  const rwf = (n) => `RWF ${Number(n).toLocaleString('en-US')}`;
  return [
    'MOTORCYCLE HIRE AGREEMENT',
    '',
    'Note: this is a standard template. It has not yet been reviewed by a lawyer.',
    '',
    `1. Owner: RUNHTec Contractors Ltd ("the Owner").`,
    `2. Rider: ${rider.full_name}, phone ${rider.phone}, national ID ${rider.national_id || 'on file'} ("the Rider").`,
    `3. Motorcycle: ${motorcycle.make} ${motorcycle.model}, registration ${motorcycle.registration_no}${motorcycle.chassis_no ? `, chassis ${motorcycle.chassis_no}` : ''}.`,
    `4. Start date: ${startDate}.`,
    `5. Hire charge: ${rwf(dailyRate)} per day, Monday to Saturday. Sunday is not charged. Days are billed in pairs: Monday and Tuesday, Wednesday and Thursday, Friday and Saturday. Each pair is due on its first day. A pair cut short by the start or end of the hire is billed only for the days inside the hire.`,
    '6. Payments are made by MTN MoMo, Airtel Money, bank transfer, or cash. Each payment is applied to the oldest unpaid period first.',
    '7. The Rider must keep the motorcycle in good condition, use it lawfully, and report any accident or fault the same day.',
    '8. Maintenance and servicing are carried out by the Owner. Damage caused by the Rider\'s negligence is the Rider\'s responsibility [amount and procedure to be confirmed].',
    '9. If charges fall into arrears, the Owner may suspend the Rider. Suspension does not cancel the arrears.',
    '10. Either party may end the hire by written notice. The Rider must return the motorcycle and any keys and papers on the end date.',
    '11. Personal data is used only for this hire and is kept in line with Rwandan data protection law.',
    '12. This agreement is governed by the laws of the Republic of Rwanda.',
    '',
    'Signatures are recorded electronically. The Rider signs by typing their full name. Staff countersign. A notary records the stamp.',
  ].join('\n');
}

// Fingerprint of the signed text. Changing the stored body later makes the check fail.
const contractHash = (body) => sha256(body);

// A private link for a rider. Only the hash is stored, so a database leak does not expose working links.
function newPortalToken() {
  return crypto.randomBytes(32).toString('hex');
}
const hashToken = (token) => sha256(`portal:${token}`);

module.exports = { buildContractBody, contractHash, newPortalToken, hashToken };
