# BUSY Infotech Sales CRM — Reviewer guide

## Links

- **Repository:** [github.com/ER-RIFA/sales_crm](https://github.com/ER-RIFA/sales_crm)
- **Frontend:** [sales-crm-frontend-eight.vercel.app](https://sales-crm-frontend-eight.vercel.app)
- **Backend:** [sales-crm-v30n.onrender.com](https://sales-crm-v30n.onrender.com)

## Trying the app

Open the deployed frontend or run it locally using the steps in
[README.md](README.md). The backend may take a little while to respond after it
has been idle.

Registration creates a Sales Rep account. To sign in as a Manager, use one of
the demo accounts below. Those accounts are usable only when the backend is
connected to a populated sales_crm_demo_v2 database.

| Role | Name | Email | Password |
|---|---|---|---|
| Manager | BUSY Infotech Demo Manager | manager@crm-demo.com | BusyCRM-Review-Manager-2026! |
| Sales Rep | Aarav Mehta | rep1@crm-demo.com | BusyCRM-Review-Rep1-2026! |
| Sales Rep | Diya Kapoor | rep2@crm-demo.com | BusyCRM-Review-Rep2-2026! |
| Sales Rep | Kabir Shah | rep3@crm-demo.com | BusyCRM-Review-Rep3-2026! |

The demo seeder defines these accounts and targets only sales_crm_demo_v2.
It verifies the database selected in the URI and the name reported by the
connection before it loads models or writes. It uses a transaction and does not
drop or reset existing data. The seeder has not been run as part of this review.
The hosted backend's current database contents and configuration have not been
verified here, so demo login should be confirmed before the review.

## Technology choices

| Part | Choice | Reason |
|---|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, React Router | Component-based screens, checked data shapes, and a local build tool. |
| Backend | Node.js, Express 5, TypeScript | A separate API with route, controller, and service layers. |
| Database | MongoDB Atlas and Mongoose | Document storage with models, validation, indexes, and transactions. |
| Authentication | JWT and bcryptjs | Signed request tokens and hashed passwords. |
| Tests | Node test runner, Supertest, mongodb-memory-server, Playwright | Backend API tests with a temporary database and browser tests with mocked API responses. |

## Assignment checklist

“Done” means the feature is present in the repository implementation. The live
deployment or demo database may not yet reflect the latest local changes.

| # | Requirement | Status | Implementation |
|---|---|---|---|
| 1 | Accounts and roles | **Done** | Sales Rep registration, Manager provisioning, JWT login, and backend role and record-access checks. |
| 2 | Companies | **Done** | Create, edit, archive, restore, assign owners, and show accessible linked Deals. Archiving preserves Deals. |
| 3 | Deals | **Done** | Create, read, update, and delete with Company, owner, expected close date, and Decimal128 value. |
| 4 | Deal lifecycle | **Done** | Six stages, stage probabilities, one-step backward moves with a reason, closed-stage restrictions, and Manager reopen. |
| 5 | Collaborators | **Done** | Separate Company and Deal sharing with VIEW or EDIT permissions. |
| 6 | Deal discovery | **Done** | Server-side search, Company/stage/owner filters, sorting, pagination, and total count. |
| 7 | Bulk actions and CSV | **Done** | Manager reassignment, forward bulk stage changes with per-Deal results, and CSV export of visible open Deals. |
| 8 | Dashboard | **Done** | Open Deals, exact unweighted and weighted pipeline totals, stage and owner breakdowns, monthly outcomes, and eight weekly win buckets. |
| 9 | Activity history | **Done** | Deal creation, stage and owner changes, notes, and reopening are recorded. Mongoose middleware rejects edits and deletes through the model. |
| 10 | Past-due alerts | **Done** | Overdue open Deals are listed; owners can dismiss them, and a changed close date or owner makes the alert eligible again. |

## Checks

The latest local verification recorded for this workspace:

- Backend: 141 tests passed.
- Playwright: 11 tests passed.
- Frontend and backend production builds passed.
- Backend and frontend TypeScript checks passed.
- Frontend lint passed with 24 warnings in existing code.

Backend tests use a local mongodb-memory-server replica set, not the hosted
Atlas database. Playwright stubs API calls. The demo seeder was not run.

## Known limitations

- The live backend may need to be updated and configured to use the demo
  database before the listed demo accounts work.
- There is no password reset, email verification, refresh token, or
  server-side session revocation.
- Past-due alerts appear in the app but are not sent by email or webhook.
- Deal and collaborator screens are large feature modules. Splitting them
  would make future changes easier.
- Deal search and dashboard totals run against the database on each request;
  additional indexing, search support, or caching may be needed if the dataset
  grows.

Actual development hours were not tracked, so I have not estimated them.

## What I would improve next

1. Break the largest feature screens into smaller components and hooks.
2. Add account recovery and email verification if required.
3. Add filters to reports and CSV export.
4. Review query performance with a larger dataset.

## Least satisfactory part

The Deals screen is the part I am least satisfied with. It combines list
filters, pagination, bulk actions, pipeline behavior, detail views, notes, and
activity in one large component. It works, but the file is difficult to change
without affecting several parts of the screen.
