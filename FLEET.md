# Fleet module (inside RUNHTec ERP)

The motorcycle fleet system lives inside the ERP as its own module. It has its own dashboard at `/fleet`,
its own sub-navigation, and its own API under `/api/fleet`. Riders get a private page at `/rider/<link>`.
The module uses the ERP's sign-in, roles, audit log, database pool, ID generator and time zone (Africa/Kigali).

Status: **built but not yet run against a database.** Unit tests for the business rules and contract
hash pass (`node --test test/fleet.rules.test.js`, 8 tests). Routes and pages have only been syntax-checked,
and the web app has not been compiled. Run the checklist below on a preview before relying on it.

## Current access (as of 7 December 2026)

- **Staff access is unchanged:** admins, and anyone switched on for Fleet on the Users page.
- **Rider access is reopened by setting `FLEET_RIDER_PORTAL=on`** in the server's environment (Render). Until that is set, the rider page and API answer "not available yet" and new rider links are refused.
- **Old rider links stay revoked.** When rider access was switched off, the server cleared every stored link. Setting the switch to `on` does not restore them. Each rider needs a new link: Fleet → Riders → **Portal link**. The link is shown once, so copy it then.
- **Riders' links never affect the ERP's own client or vendor portals.** Those use separate tokens and were not changed.
- The web app has **not been compiled** in this environment (dependency install failed here). Run `npm install` and `npm run build` in `apps/web` on your machine, or check the build on the Render preview.

## Who can use it

- `super_admin` and `admin`: always.
- Everyone else: only if an administrator switches on **Fleet** for them on the Users page (`users.can_manage_fleet`).
- Riders do not have ERP accounts. They use their private link (see below).

## Business rules (confirm these with the business)

- **RWF 6,000 per day, Monday to Saturday. Sunday is free for the rider.** The rate is set per assignment (default 6,000).
- Days are billed in fixed pairs: **Mon+Tue, Wed+Thu, Fri+Sat**. A full pair is RWF 12,000 and is due on its first day (Monday, Wednesday or Friday).
- A pair cut short by the start or end of the hire is billed only for the days inside the hire. For example, a hire that starts on a Tuesday pays RWF 6,000 for that Tuesday.
- Days after the end date are not charged. If a hire ends in the middle of a pair, unpaid charges for that pair are reduced to the days worked. Paid charges are not changed.
- Payments go to the oldest unpaid charges first.
- A suspended or inactive rider stops accruing new charges. Existing arrears stay.
- Ending an assignment removes unpaid charges that start after the end date. Paid history is kept.
- A motorcycle or rider can have only one open assignment at a time (enforced by the database).
- Mobile money and bank payments need a transaction reference. A reference cannot be recorded twice for the same method.
- Expenses and service records are corrected, not deleted.
- National IDs are shown masked. Reveal is logged in the activity log.

## Contracts (automatic)

1. Assigning a motorcycle creates a hire contract automatically. The text is generated from the rider and motorcycle details.
2. **Rider signs** on their private page by ticking "I agree" and typing their full name exactly as registered. The time and IP address are stored.
3. **Staff countersign** on the contract page (Fleet → Contracts).
4. **A notary records** their name, registration number, date, and optionally a stamp file id. The app records these details; it cannot perform notarization itself. A real notary (or a licensed e-notary service) must do that step.
5. Signed contracts are kept. There is no delete. Each contract stores a SHA-256 hash of its text. The contract page and the rider's page show "intact", or a warning if the text was changed in the database.

**Before real use:** have a lawyer review the template in `apps/server/src/fleet/contracts.js`, including the damage clause (clause 8), which is marked as to be confirmed.

## Rider private page

- Fleet → Riders → **Portal link** creates a link like `/rider/<token>`. It is shown once. Copy it and send it to the rider.
- Creating a new link makes the old one stop working.
- The rider can see their motorcycle, balance, recent charges and payments, and contracts, and can sign.
- Only a hash of the token is stored, so the database alone cannot be used to open riders' pages.

## Where things are

| Area | Files |
|---|---|
| Schema | `apps/server/src/migrations/010_fleet.sql` (tables prefixed `fleet_`), `can_manage_fleet` in `migrate.js` |
| Business rules (pure, tested) | `apps/server/src/fleet/rules.js` |
| Charges and payment allocation | `apps/server/src/fleet/obligations.js` |
| Contract text, hash, portal tokens | `apps/server/src/fleet/contracts.js` |
| Access check | `apps/server/src/fleet/access.js` |
| Input checks and user-facing errors | `apps/server/src/fleet/validate.js`, `apps/server/src/fleet/http.js` |
| Activity log helper | `apps/server/src/fleet/db.js` |
| Charge job | `apps/server/src/fleet/scheduler.js` (every `FLEET_OBLIGATION_INTERVAL_MIN` minutes, default 360) |
| Staff API | `apps/server/src/routes/fleet/` (dashboard, vehicles, money, service, contracts) |
| Rider portal API (public, token-protected) | `apps/server/src/routes/fleet/portal.js` |
| Staff web pages | `apps/web/src/pages/fleet/FleetLayout.jsx`, `FleetPages.jsx`, `FleetContracts.jsx` |
| Rider web page (public) | `apps/web/src/pages/fleet/RiderPortalPage.jsx`, route `/rider/:token` in `App.jsx` |

## Deploying a preview (Render)

1. The branch `wip/fleet-module` is pushed. Do **not** merge into `main` until it has been tested. `main` auto-deploys to live.
2. In Render, create a preview service from this branch (rootDir `apps/server`, start command `node src/index.js`).
   Use a separate database, not the live one, because migrations run on start.
3. Set the same environment variables as the live service. Optionally set `FLEET_OBLIGATION_INTERVAL_MIN`.
4. Open the preview, sign in as an admin, and go to **Fleet**. Check that `/rider/<token>` loads without signing in.

## Manual test checklist

1. Add a motorcycle and a rider. Check the registration and national ID are unique.
2. Assign the motorcycle. Check a contract appears under Contracts, and that charges appear on the rider's details.
3. Create a portal link for the rider and open it in a private browser window. Check the balance and contract show.
4. Sign the contract on the rider page with the wrong name (refused), then the right name.
5. Countersign as staff, then record a notary. Check the stage becomes "notarized" and the integrity check says "intact".
6. Record a cash payment and a mobile-money payment with a reference. Record the same reference again: it must be refused.
7. Open a receipt. Check the balance line.
8. Suspend the rider. Check no new charges appear after the job runs.
9. Unassign the motorcycle. Check unpaid charges after the end date are removed and paid ones remain.
10. Add an expense and a service record. Check the monthly report and CSV download match.
11. Turn on Fleet for a non-admin user on the Users page. Check they see Fleet, and that a user without it is redirected away from `/fleet`.

## Not yet built

- Receipt and notary stamp **upload** in the pages (the API takes an existing file id; the pages take the id as text).
- Sending the portal link automatically by SMS or WhatsApp (staff copy it for now).
- GPS tracking, PDF export of contracts, reminders for arrears.
- Automated tests for the routes (they need a MySQL database).
- The monthly report counts maintenance cost and any "servicing" expense separately, so enter a service once, either as a service record or as an expense, not both.
- Existing charges from the earlier weekly build are not migrated. The migration was changed in place because the fleet module has not been deployed. Any preview database that already ran the old 010 must be recreated.
