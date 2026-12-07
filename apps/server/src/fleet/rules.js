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

// Charging periods run every PERIOD_DAYS days from the start date (day 1 is the start date).
// A period is charged on its first day, once that day has arrived. Charging stops at the end date.
const PERIOD_DAYS = 2;
function chargeablePeriods(startYmd, endYmd, todayYmd, days = PERIOD_DAYS) {
  const periods = [];
  for (let p = startYmd; p <= todayYmd && (!endYmd || p <= endYmd); p = addDays(p, days)) periods.push(p);
  return periods;
}

// Standard rate: RWF 6,000 per day, charged on every day except Sunday (Sunday is free for the rider).
const DAILY_RATE = 6000;
const isSunday = (ymd) => new Date(`${ymd}T00:00:00Z`).getUTCDay() === 0;

// Amount for one period: the daily rate for each non-Sunday day in the period. Days after the end date are not charged.
// A 2-day period is 12,000, or 6,000 when one of its days is a Sunday.
function periodCharge(startYmd, dailyRate, endYmd, days = PERIOD_DAYS) {
  let total = 0;
  for (let i = 0; i < days; i++) {
    const day = addDays(startYmd, i);
    if (endYmd && day > endYmd) break;
    if (!isSunday(day)) total += dailyRate;
  }
  return total;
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
  chargeablePeriods,
  PERIOD_DAYS,
  DAILY_RATE,
  isSunday,
  periodCharge,
  planAllocations,
  csvCell,
  toCsv,
};
