# Approvals and client agreements (branch wip/approvals)

Not merged. Merge only after the checks below pass on a copy with a real database.

## Approval chain
Applies to project costs, invoices and payments.

1. Whoever creates the record submits it. A project manager's cost, or a quotation-made invoice, starts here.
2. Accountant step: an accountant or the Super Administrator approves. If an accountant prepares the record, that counts as this step, and nobody approves their own work at this step.
3. Final step: only the Super Administrator.

Enforced on the server (approvals.js), not only in the screens:
- An invoice cannot be set to `sent` or `paid` until both steps are done.
- A payment cannot be set to `completed` by an edit. It becomes completed only when the final approval is given. Then the referral credit, reward and invoice status sync run.
- A project cost cannot be marked paid until both steps are done. The `approved` flag can't be set through the form.
- Changing the amount, total, items or client after approval starts the chain again.
- A sent or paid invoice, a completed payment or a paid cost cannot change its money at all. Cancel it and issue a new one.
- A step can be returned with a reason. The record stays in the queue, and both steps must be done again.

Every submission, approval, return and change is stored in `approval_events`, with the person and time. Staff see it under History on the Approvals page (sidebar: Approvals, visible to accountants and the Super Administrator).

Records made before this change: each gets one "submitted" entry, so it appears in the queue. Records already sent, paid, completed or approved count as fully approved, so nothing already out is stopped. The backfill runs on every start but only touches records with no approval history.

## Client accepts a quotation (app)
In one transaction: the quotation becomes accepted, the client's typed name and time are stored, a simple agreement is saved (`client_agreements`, with a content hash and an integrity check), and a draft invoice is created that waits for approval. The invoice is sent only after the chain completes. The agreement text is a template marked "needs lawyer review".

## Client project page
Shows the project manager, lead technician and technicians with name, role, phone and email (only for the client's own projects), and the signed agreements. Project messages were already there.

## Tests
- Logic: `node apps/server/test/approvals.chain.test.js` (stubbed database, 26 checks).
- Not yet run: the web build, and the server against MySQL. Before merging, run the server with a real database, then:
  1. As a project manager, log a cost. As an accountant, approve it. As the Super Administrator, give the final approval. Check the cost shows as approved and can then be paid.
  2. Create an invoice, try to set it to Sent (refused until approved), approve it, then send it.
  3. Create a payment. Check it is pending. Approve it as accountant and then as Super Administrator. Check it becomes completed and the invoice updates.
  4. As a client, accept a quotation in the app. Check the agreement and the draft invoice appear, and the Approvals queue shows the invoice.
  5. As a client, open a project. Check the team card and the signed agreement show.
