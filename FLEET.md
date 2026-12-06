# Fleet module (inside RUNHTec ERP)

The motorcycle fleet system lives inside the ERP as its own module. It has its own dashboard at `/fleet`,
its own sub-navigation, and its own API under `/api/fleet`. It uses the ERP's sign-in, roles, audit log,
database pool, ID generator and time zone (Africa/Kigali).

Status: **built but not yet run against a database.** The unit tests for the business rules pass
(`node --test test/fleet.rules.test.js`). The routes and pages have only been syntax-checked. Run the
checklist below on a preview before relying on it.

## Who can use it

- `super_admin` and `admin`: always.
- Everyone else: only if an administrator switches on **Fleet** for them on the Users page (`users.can_manage_fleet`).
- Riders, clients and vendors never get access through this flag.

## Where things are

| Area | Files |
|---|---|
| Schema | `apps/server/src/migrations/010_fleet.sql` (tables prefixed `fleet_`), `can_manage_fleet` column in `migrate.js` |
| Business rules (pure, tested) | `apps/server/src/fleet/rules.js` |
| Charges and payment allocation | `apps/server/src/fleet/obligations.js` |
| Access check | `apps/server/src/fleet/access.js` |
| Input checks and user-facing errors | `apps/server/src/fleet/validate.js`, `apps/server/src/fleet/http.js` |
| Activity log helper | `apps/server/src/fleet/db.js` |
| Weekly charge job | `apps/server/src/fleet/scheduler.js` (every `FLEET_OBLIGATION_INTERVAL_MIN` minutes, default 360) |
| API routes | `apps/server/src/routes/fleet/` (dashboard, vehicles, money, service) |
| Web pages | `apps/web/src/pages/fleet/` (FleetLayout, FleetPages) |
| Sidebar and route guard | `apps/web/src/config/navigation.js`, `apps/web/src/lib/permissions.js`, `apps/web/src/App.jsx` |

## Business rules (confirm these with the business)

- Weekly charge: RWF 35,000 by default. Weeks run Monday to Sunday.
- Charged from the Monday of the start week (the whole start week is charged).
- Each week is due on its Monday.
- Payments go to the oldest unpaid weeks first.
- A suspended or inactive rider stops accruing new charges. Existing arrears stay.
- Ending an assignment removes unpaid charges after the end week. Paid history is kept.
- A motorcycle or rider can have only one open assignment at a time (enforced by the database).
- Mobile money and bank payments need a transaction reference. A reference cannot be recorded twice for the same method.
- Expenses and service records are corrected, not deleted.
- National IDs are shown masked. Reveal is logged in the activity log.

## Deploying a preview (Render)

1. Push the `wip/fleet-module` branch. Do **not** merge into `main` until it has been tested. `main` auto-deploys to live.
2. In Render, create a preview service from this branch (rootDir `apps/server`, start command `node src/index.js`).
   Use a separate database, not the live one, because migrations run on start.
3. Set the same environment variables as the live service. Optionally set `FLEET_OBLIGATION_INTERVAL_MIN`.
4. Open the preview, sign in as an admin, and go to **Fleet**.

## Manual test checklist

1. Add a motorcycle and a rider. Check the registration and national ID are unique.
2. Assign the motorcycle. Check weekly charges appear for the rider (Riders → Details shows the balance).
3. Record a cash payment and a mobile-money payment with a reference. Record the same reference again: it must be refused.
4. Open a receipt. Check the balance line.
5. Suspend the rider. Check no new charges appear after the job runs.
6. Unassign the motorcycle. Check unpaid charges after the end date are removed and paid ones remain.
7. Add an expense and a service record. Check the monthly report and CSV download match.
8. Turn on Fleet for a non-admin user on the Users page. Check they see Fleet, and that a user without it is redirected away from `/fleet`.

## Not yet built

- Receipt file upload for expenses (the API accepts an existing file id; the page does not upload yet).
- GPS tracking, PDF export, SMS reminders.
- Automated tests for the routes (they need a MySQL database).
- Monthly report currently counts maintenance cost and any "servicing" expense separately, so enter a service once, either as a service record or as an expense, not both.
