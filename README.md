# Sales CRM

Sales CRM is a full-stack customer and deal management application for teams
that need shared account visibility, controlled deal ownership, and an auditable
sales pipeline. It provides role-based access for Managers and Sales
Representatives, with Company and Deal collaboration scoped independently.

The application is implemented as a React/TypeScript frontend and an
Express/TypeScript API backed by MongoDB Atlas through Mongoose. This README
describes the implementation in this repository; it does not claim independent
verification against an unavailable external acceptance rubric.

## Features

- **Authentication and user roles:** registration, login, current-user lookup,
  bcryptjs password hashes, short-lived JWT bearer tokens, and Manager /
  Sales Representative authorization.
- **Companies:** create, list, view, update, archive, and restore Companies;
  assign and transfer Sales Rep ownership; and manage Company collaborators.
- **Deals and pipeline:** create, list, view, update, and delete Deals; search,
  filter, sort, and paginate the discovery list; advance or move back through
  lifecycle stages; and reopen closed Deals as a Manager.
- **Collaboration:** manage separate Company and Deal collaborator lists with
  `VIEW` and `EDIT` permissions. Access to a Company does not imply access to
  its Deals, or vice versa.
- **Activity:** Deal creation, stage changes, reopening, ownership reassignment,
  and notes are recorded as Deal activity. Users with Deal read access can view
  its history; a paginated activity feed supports filters.
- **Dashboard and alerts:** visible open-Deal counts and breakdowns, an exact
  weighted pipeline total calculated without floating-point arithmetic,
  monthly closed-Deal totals, an eight-week won chart, and past-due alerts
  with owner-only dismissal.
- **Reports and exports:** report views use the dashboard API and download an
  authenticated CSV export of visible open Deals.
- **Bulk operations:** Managers can bulk-reassign Deals; users with the
  appropriate Deal edit access can bulk-advance stages. Each Deal is processed
  independently and results are returned per item.

## Roles and permissions

| Role | Main capabilities |
|------|-------------------|
| **Manager** | Access all Companies and Deals, including archived Companies; assign and transfer Sales Rep ownership; archive/restore Companies; manage collaborators; reopen closed Deals; bulk-reassign Deals; and view Manager-wide dashboard and report data. |
| **Sales Representative** | Create Companies and Deals they own; access their own Companies and Deals; access Companies or Deals shared with them; and edit shared resources only when their collaborator permission is `EDIT`. A Sales Rep can dismiss a past-due alert only for a Deal they currently own. |

Collaborator memberships are stored separately for Companies and Deals.
`VIEW` grants read access, while `EDIT` also grants updates to ordinary
business fields. Owners and Managers manage collaborator membership. Only
Managers can transfer ownership or archive/restore Companies; only Deal owners
and Managers can delete Deals. Company collaboration never grants Deal
visibility, and Deal collaboration never grants access to the associated
Company.

## Technology stack

| Area | Technologies |
|------|--------------|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express 5, TypeScript |
| API validation | Zod |
| Authentication | JSON Web Tokens (`jsonwebtoken`), `bcryptjs` |
| Database | MongoDB Atlas, Mongoose |
| Backend testing infrastructure | Node test runner, Supertest, `mongodb-memory-server` |

## Architecture and project structure

The frontend communicates with the REST API under `/api`. During local
development, Vite proxies `/api` requests to the backend at
`http://localhost:3001`.

- `frontend/src/main.tsx` mounts the React application.
- `frontend/src/App.tsx` contains the application shell, navigation, and
  implemented CRM views.
- `frontend/src/index.css` contains the application styles.
- `backend/src/app.ts` configures Express, mounts API routes, and handles
  errors.
- `backend/src/routes/` and `backend/src/controllers/` define and handle API
  endpoints.
- `backend/src/services/` contains business rules and database operations.
- `backend/src/models/` contains the Mongoose models.
- `backend/src/middleware/` contains authentication and role authorization.
- `backend/src/validators/` contains Zod request schemas.

The API connects to MongoDB before listening and initializes required model
indexes at startup. See [docs/architecture.md](docs/architecture.md) for
request flows and endpoint behavior, and [docs/schema.md](docs/schema.md) for
model fields, indexes, and relationships.

## Authentication and authorization

Public registration creates a `SALES_REP`; clients cannot choose a role.
Managers are provisioned through the manager seed command. Passwords are
hashed with bcryptjs. Login returns a short-lived JWT and an allowlisted safe
user profile. Protected requests send the token as
`Authorization: Bearer <token>`. Middleware verifies its signature and expiry
and checks that the user still exists with the same role.

Tokens are stateless: there is no server-side revocation store or logout API.
The client logs out by discarding its token, which remains valid only until
expiry. Access checks are enforced by the backend, not by frontend filtering.

## Data model

The core Mongoose collections are:

- **User:** identity, unique normalized email, password hash, and role.
- **Company:** company details, one Sales Rep owner, and nullable archival
  timestamp.
- **Deal:** one Company reference, one Sales Rep owner, a Decimal128 value,
  expected close date, lifecycle stage, and internal past-due dismissal
  context.
- **CompanyCollaborator / DealCollaborator:** independent resource-to-Sales
  Rep memberships with `VIEW` or `EDIT` permission and unique resource/user
  indexes.
- **DealActivity:** append-only history linked to a Deal and actor.

Company archival is soft and does not delete Companies or their Deals. Deals
continue to reference their Company and owner; collaborator memberships are
not embedded in either resource. No separate Alert collection is used.

## API overview

All endpoints are prefixed with `/api`. Protected routes require a bearer
token; role and resource-level checks are applied by the backend.

| Area | Main routes and functionality |
|------|-------------------------------|
| Health | `GET /api/health` |
| Authentication | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| Users | `GET /users/sales-reps` (Manager-only safe Sales Rep options) |
| Companies | Create/list/detail/update at `/companies`, `/:companyId/archive`, `/:companyId/restore`, and `/:companyId/collaborators` (there is no Company delete endpoint) |
| Deals | `/deals` CRUD, `/:dealId/stage`, `/:dealId/reopen`, notes, and per-Deal activity |
| Collaboration | Company and Deal collaborator list/add/remove and eligible collaborator options |
| Activity feed | `GET /deals/activity` with pagination and supported filters |
| Dashboard | `GET /dashboard` |
| Past-due alerts | `GET /alerts/past-due` and owner-only dismissal |
| Bulk operations | `POST /deals/bulk/reassign` and `POST /deals/bulk/stage` |
| CSV export | `GET /deals/export.csv` |

The detailed routes, filters, response shapes, and access rules are documented
in [docs/architecture.md](docs/architecture.md).

## Deal lifecycle and activity

The lifecycle stages are `NEW`, `QUALIFIED`, `PROPOSAL`, `NEGOTIATION`, `WON`,
and `LOST`. Forward transitions follow that order, with `NEGOTIATION` able to
close as `WON` or `LOST`. Adjacent backward transitions are supported and
require a non-empty reason. Stage transitions are handled separately from
ordinary Deal updates and record activity transactionally with the change.

Only Managers can reopen a closed Deal. Reopening restores its stored
pre-closure stage rather than accepting a client-selected destination. Deal
creation, stage changes, reopening, and ownership reassignment are represented
in `DealActivity`; notes append `NOTE_ADDED` events. Activity records are
append-only through the Mongoose model.

## Dashboard, alerts, reports, and bulk actions

The dashboard reports open Deals visible to the requesting user, breakdowns by
stage and owner, current UTC-month WON/LOST totals, and eight Monday-start UTC
weekly WON buckets. Historical closure totals are derived from Deal activity.
It also returns the exact decimal weighted total for all visible open Deals,
calculated from their Decimal128 values. The probability percentages below
are approved project assumptions; the assignment did not specify numerical
percentages.

| Stage | Assumed probability |
|-------|---------------------|
| `NEW` | 10% |
| `QUALIFIED` | 25% |
| `PROPOSAL` | 50% |
| `NEGOTIATION` | 75% |
| `WON` | 100% |
| `LOST` | 0% |

Past-due alerts use Deal visibility rules. A Deal becomes past due at the start
of the UTC day after its expected close date; only its current owner may
dismiss it. Dismissal is kept as internal Deal context, is idempotent, and
does not create Deal activity or update the Deal timestamp.

Reports reuse the dashboard endpoint for the authorized open-Deal count and
weighted total, and the CSV download endpoint for exports. Bulk requests accept
1–100 unique Deal IDs and return a result for each Deal.
Each item uses its own transaction, so one rejection does not roll back other
successful items in the same request.

## CSV export

`GET /api/deals/export.csv` streams only open Deals visible to the
authenticated user. `WON` and `LOST` Deals are excluded; a missing legacy stage
is treated as `NEW`. The export includes Deal ID, title, Company name, owner
ID, stage, exact Decimal128 value, stage-weighted value, and expected close
date. CSV fields are escaped, and potentially formula-interpreted user text is
neutralized. The stage-weighted value uses the centralized project probability
assumptions and exact scaled-integer arithmetic, preserving the full decimal
result without JavaScript floating-point conversion.

## Local setup

Requirements: Node.js 22.18 or newer and npm with workspace support.

1. Install the root npm workspaces:

   ```sh
   npm install
   ```

2. Configure the backend runtime with a MongoDB Atlas connection string and
   JWT settings. The documented variable names are shown as placeholders:

   ```text
   MONGODB_URI=<MongoDB Atlas connection string>
   JWT_SECRET=<secret of at least 32 characters>
   JWT_EXPIRY=<expiry in seconds; defaults to 3600>
   ```

   To provision the initial Manager, configure the documented seed inputs:

   ```text
   MANAGER_NAME=<manager name>
   MANAGER_EMAIL=<manager email>
   MANAGER_PASSWORD=<manager password>
   ```

   Keep actual credentials and local environment files out of version
   control. The backend requires a MongoDB connection and initializes indexes
   before it accepts requests.

3. If this is the first run, create the Manager account:

   ```sh
   npm run seed:manager
   ```

4. Start the backend and frontend in separate terminals:

   ```sh
   npm run dev:backend
   npm run dev:frontend
   ```

   Open the Vite URL, normally `http://localhost:5173`. The API is available
   at `http://localhost:3001`; its health endpoint is
   `http://localhost:3001/api/health`.

The workspaces can also be started independently with
`npm run dev --workspace backend` and `npm run dev --workspace frontend`.

## Validation status

The last confirmed backend test run in the project history was after Stage 14:
127 passed, 0 failed, and 0 skipped. Stages 15 and 16 did not change backend
files. Stage 20 adds backend implementation and tests; no subsequent test run
is claimed because execution awaits explicit authorization.

