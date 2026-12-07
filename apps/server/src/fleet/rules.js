// Pure fleet rules: dates, which 2-day periods a rider is charged, how a payment is applied,
// monthly ranges and CSV output. No database access, so these can be tested on their own.
// Dates are YYYY-MM-DD strings in Kigali time (the same business time zone the ERP uses).

const TZ = 'Africa/Kigali';

function todayKigali(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function parseYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s ? d : null;
}

function isValidYmd(s) {
  return parseYmd(s) !== null;
}

function addDays(ymd, days) {
  const d = parseYmd(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// The Monday on or before the given date. Weeks run Monday to Sunday.
function mondayOf(ymd) {
  const d = parseYmd(ymd);
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  return addDays(ymd, -daysSinceMonday);
}

// First and last day of a month written as YYYY-MM. Returns null for anything else.
function monthRange(ym) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(ym || ''));
  if (!m) return null;
  const nextStart = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1)).toISOString().slice(0, 10);
  return { start: `${ym}-01`, end: addDays(nextStart, -1) };
}

// Standard rate: RWF 6,000 per day, charged Monday to Saturday. Sunday is free for the rider.
const DAILY_RATE = 6000;
const isSunday = (ymd) => new Date(`${ymd}T00:00:00Z`).getUTCDay() === 0;

// Billing pairs fixed by weekday: Mon+Tue, Wed+Thu, Fri+Sat. Sunday belongs to no pair.
// Returns the first day of the pair that contains the given date, or null for a Sunday.
function pairStart(ymd) {
  const dow = parseYmd(ymd).getUTCDay(); // 0 = Sunday ... 6 = Saturday
  if (dow === 0) return null;
  if (dow <= 2) return addDays(ymd, 1 - dow); // Mon or Tue -> Monday
  if (dow <= 4) return addDays(ymd, 3 - dow); // Wed or Thu -> Wednesday
  return addDays(ymd, 5 - dow); // Fri or Sat -> Friday
}

// Every billing period a rider owes up to today, inside the assignment dates.
// A pair is billed in full on its first day, even if its second day is still to come, so it is billed once.
// A pair cut short by the start or end date is billed only for the days inside the assignment.
// Returns [{ period_start, due_date, amount }]. due_date is the first charged day.
function billingPeriods(startYmd, endYmd, todayYmd, dailyRate) {
  const keys = new Set();
  for (let d = startYmd; d <= todayYmd && (!endYmd || d <= endYmd); d = addDays(d, 1)) {
    const key = pairStart(d);
    if (key) keys.add(key);
  }
  const out = [];
  for (const key of keys) {
    const days = [key, addDays(key, 1)].filter((day) => day >= startYmd && (!endYmd || day <= endYmd));
    if (days.length === 0) continue;
    out.push({ period_start: key, due_date: days[0], amount: days.length * dailyRate });
  }
  return out.sort((a, b) => (a.period_start < b.period_start ? -1 : a.period_start > b.period_start ? 1 : 0));
}

// open: [{ id, owed }], oldest first. available: money from one payment not yet applied.
// Returns [{ obligation_id, amount }]. The oldest obligations are cleared first.
function planAllocations(open, available) {
  let left = Math.max(0, Math.floor(Number(available) || 0));
  const plan = [];
  for (const o of open) {
    if (left <= 0) break;
    const owed = Math.max(0, Math.floor(Number(o.owed) || 0));
    if (owed === 0) continue;
    const take = Math.min(owed, left);
    plan.push({ obligation_id: o.id, amount: take });
    left -= take;
  }
  return plan;
}

// Quotes a CSV cell when needed. Text starting with = + - @ gets a leading apostrophe,
// so a spreadsheet cannot run it as a formula.
function csvCell(value) {
  if (value === null || value === undefined) return '';
  let s = String(value);
  if (typeof value === 'string' && /^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// A byte-order mark is added so Excel reads accented names correctly.
function toCsv(rows) {
  return `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

module.exports = {
  todayKigali,
  parseYmd,
  isValidYmd,
  addDays,
  mondayOf,
  monthRange,
  DAILY_RATE,
  isSunday,
  pairStart,
  billingPeriods,
  planAllocations,
  csvCell,
  toCsv,
};
