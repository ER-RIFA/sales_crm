# BUSY Infotech Sales CRM

This project is a CRM for tracking Companies, Deals, sales ownership, and work
shared between Sales Reps. Managers can see the team workspace; Sales Reps see
records they own or have permission to access.

## Links

- Repository: [github.com/ER-RIFA/sales_crm](https://github.com/ER-RIFA/sales_crm)
- Frontend: [sales-crm-frontend-eight.vercel.app](https://sales-crm-frontend-eight.vercel.app)
- Backend: [sales-crm-v30n.onrender.com](https://sales-crm-v30n.onrender.com)

The live frontend and API are deployed separately. The backend may take longer
to respond after a period of inactivity. Demo login availability depends on the
hosted backend being connected to the seeded demo database; see [Demo data](#demo-data).

## What it does

- Create and manage Companies, assign owners, and archive or restore records.
- Create Deals linked to Companies, track their values and expected close dates,
  and move them through the sales pipeline.
- Share Companies and Deals with Sales Reps using `VIEW` or `EDIT` access.
- Search, filter, sort, and page through Deals; perform supported bulk actions
  and export visible open Deals as CSV.
- Review pipeline totals, stage and owner breakdowns, recent wins and losses,
  activity history, and overdue Deals.

## Technology

| Part | Technology | Why it is used here |
|---|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, React Router | React builds the screens from components; TypeScript checks data shapes; Vite runs and bundles the app. |
| Backend | Node.js, Express 5, TypeScript | Express handles API requests, and TypeScript keeps request and service code easier to follow. |
| Database | MongoDB Atlas and Mongoose | MongoDB stores the CRM records; Mongoose models describe those records and provide queries, validation, and indexes. |
| Validation | Zod | Request data is checked before it reaches service logic. |
| Authentication | JWT and bcryptjs | Passwords are hashed; login returns a signed token for later API requests. |

## Project layout

```text
backend/       Express API, Mongoose models, services, and backend tests
frontend/      React app, feature screens, and Playwright tests
docs/          Architecture, schema, plan, decisions, and AI-use notes
README.md      Setup and project overview
SUBMISSION.md  Reviewer guide and assignment checklist
```

In the backend, routes connect URLs to controllers; controllers validate and
shape HTTP requests; services apply business rules and call Mongoose models.
The frontend groups screens by feature under `frontend/src/features/` and keeps
shared API types and helpers in `frontend/src/api/contracts.ts`.

## Run locally

Use Node.js 22.18 or newer. Install dependencies from the repository root:

```sh
npm install
```

The backend needs a MongoDB replica-set connection and a JWT secret of at least
32 characters. Set these backend variables in your local environment:

```text
MONGODB_URI=[MongoDB replica-set URI]
JWT_SECRET=[secret of at least 32 characters]
JWT_EXPIRY=[optional: token lifetime in seconds; defaults to 3600]
PORT=[optional: backend port; defaults to 3001]
```

Use your own values and do not commit them. The optional Manager seed also
needs MANAGER_NAME, MANAGER_EMAIL, and MANAGER_PASSWORD; see below.

To provision a local Manager account, configure those three variables locally,
then run:

```sh
npm run seed:manager
```

Start the backend and frontend in separate terminals from the repository root:

```sh
npm run dev:backend
npm run dev:frontend
```

The backend normally listens on `http://localhost:3001`; Vite normally serves
the frontend at `http://localhost:5173` and proxies `/api` requests to the
backend. In development, the frontend uses this Vite proxy and does not need
VITE_API_BASE_URL. For the separately deployed frontend, set this Vite build
variable to the backend API base URL, including `/api`:

```text
VITE_API_BASE_URL=[deployed backend API base URL ending in /api]
```

The frontend code falls back to `/api` if the variable is unset. Since the
deployed frontend does not proxy that path to Render, configure the variable for
the production frontend build.

## Login and permissions

Registration creates a Sales Rep account. A Manager account is provisioned
separately. When a user logs in, the backend checks the password against its
bcrypt hash and returns a short-lived JWT. The frontend keeps the token in
`sessionStorage` and sends it as a Bearer token on protected requests. The
backend verifies the token and checks that the user still exists with the same
role before allowing the request. Resource services then check ownership and
collaborator permissions. Logging out removes the token from the browser; there
is no server-side token revocation endpoint.

## Demo data

The optional demo seeder targets only the separate **`sales_crm_demo_v2`**
database. It checks that the MongoDB URI names that database and checks the
connected database name before loading models or writing. The data is added in
a transaction, and existing records are checked rather than reset. Do not run
this command against `sales_crm` or `sales_crm_demo`.

To prepare the demo, set `MONGODB_URI` in your own shell to a URI selecting
`sales_crm_demo_v2`, then run:

```sh
npm run seed:demo --workspace backend
```

The script is not run automatically. To sign in, open the frontend's login
page and use one of the accounts defined by the seed script:

| Role | Email | Password |
|---|---|---|
| Manager | manager@crm-demo.com | BusyCRM-Review-Manager-2026! |
| Sales Rep | rep1@crm-demo.com | BusyCRM-Review-Rep1-2026! |
| Sales Rep | rep2@crm-demo.com | BusyCRM-Review-Rep2-2026! |
| Sales Rep | rep3@crm-demo.com | BusyCRM-Review-Rep3-2026! |

These accounts work only if the demo database has been populated and the
backend being reviewed is configured to use it. The seed script has not been
run as part of this documentation update.

## Checks

```sh
npm run build
npm run lint
npm run test:backend
npm run test:e2e --workspace frontend
```

The backend tests use a local `mongodb-memory-server` instance. Playwright tests
stub API responses in the browser. When running Vite locally, use your own
development environment configuration.

## Further reading

- [Reviewer guide](SUBMISSION.md)
- [Architecture](docs/architecture.md)
- [Database schema](docs/schema.md)
- [Development plan](docs/plan.md)
- [Technical decisions](docs/decisions.md)
- [AI assistance](docs/ai-prompts.md)
- [Design reference](DESIGN.md)
