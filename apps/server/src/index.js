// dotenv is a local-development convenience only — it reads a .env file
// into process.env. In production hosting (e.g. Hostinger's Node.js App
// panel), environment variables are already injected directly into
// process.env by the platform, so this is entirely optional there. Wrapped
// in a try/catch and requiring it lazily so a missing/broken dotenv
// install can never prevent the app from starting in production.
try {
  require('dotenv').config();
} catch (_) {
  // dotenv not installed or not needed — fine, process.env already has
  // whatever the hosting platform injected.
}

const express = require('express');
const cors = require('cors');

const { runMigrations } = require('./migrate');
const { bootstrapAdmin } = require('./bootstrapAdmin');
const { attachUser } = require('./auth');
const authRoutes = require('./routes/auth');
const collectionsRoutes = require('./routes/collections');
const filesRoutes = require('./routes/files');
const websiteIntakeRoutes = require('./routes/websiteIntake');
const careersRoutes = require('./routes/careers');
const meRoutes = require('./routes/me');
const portalRoutes = require('./routes/portal');
const vendorRoutes = require('./routes/vendor');
const solarKitRoutes = require('./routes/solarKit');
const pushRoutes = require('./routes/push');
const clientAppRoutes = require('./routes/clientApp');
const staffLinkRoutes = require('./routes/staffLink');

const PORT = process.env.PORT || 8090;

const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

async function main() {
  await runMigrations();
  await bootstrapAdmin();
  require('./jobs').startJobs();
  require('./fleet/scheduler').startFleetJobs();
  // Rider access is off for now: any existing rider links are revoked at start-up.
  require('./fleet/portalAccess').revokeRiderLinksIfOff().catch((e) => console.error('fleet rider links:', e.message));
  // Recovery: the private staff sign-in link is printed here (Render → Logs).
  try { const { getStaffKey, staffLink } = require('./staffKey'); console.log(`[staff-link] Staff sign-in: ${staffLink(await getStaffKey())}`); } catch (e) { console.error('staff link:', e.message); }

  const app = express();
  // Behind a hosting platform's proxy (Render, Hostinger): trust the first
  // proxy so client IPs and https detection are correct.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use(cors({
    origin: allowedOrigins.length ? allowedOrigins : true,
    credentials: true,
  }));
  // Emailing a quotation/invoice carries its PDF, so that one route accepts more.
  const smallJson = express.json({ limit: '2mb' });
  const pdfJson = express.json({ limit: '12mb' });
  app.use((req, res, next) => (req.path === '/api/doc-email/send' ? pdfJson : smallJson)(req, res, next));
  app.use(attachUser);

  app.get('/api/health', (req, res) => res.json({ message: 'API is healthy.', code: 200 }));
  // Tells the sign-in page whether "Forgot password" emails can be sent.
  app.get('/api/config', (req, res) => res.json({ email: require('./mailer').emailEnabled() }));

  app.use('/api/collections', authRoutes);
  app.use('/api/collections', collectionsRoutes);
  app.use('/api/files', filesRoutes);
  app.use('/api/website-intake', websiteIntakeRoutes);
  app.use('/api/careers', careersRoutes);
  app.use('/api/me', meRoutes);
  app.use('/api/portal', portalRoutes);
  app.use('/api/vendor', vendorRoutes);
  app.use('/api/solar-kit', solarKitRoutes);
  app.use('/api/push', pushRoutes);
  app.use('/api/client', clientAppRoutes);
  app.use('/api/doc-email', require('./routes/docEmail'));
  app.use('/api/crm', require('./routes/crm'));
  app.use('/api/staff-link', staffLinkRoutes);
  app.use('/api/offers', require('./routes/projectOffers'));
  app.use('/api/referrals', require('./routes/referrals'));
  app.use('/api/commissions', require('./routes/commissions'));
  app.use('/api/applicant-contact', require('./routes/applicantContact'));
  app.use('/api/onboarding', require('./routes/onboarding'));
  app.use('/api/work-history', require('./routes/workHistory'));
  app.use('/api/receipts', require('./routes/receipts'));
  // Avelou Cafe: a separate business with its own customers, menu items and quotations.
  app.use('/api/cafe', require('./routes/cafe'));
  // Fleet module: gated to /api/fleet paths, with its own error messages.
  app.use(require('./routes/fleet'));

  app.use((req, res) => res.status(404).json({ message: 'Not found.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ message: 'Internal server error.' });
  });

  app.listen(PORT, () => {
    console.log(`RUNHTec server listening on :${PORT}`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
