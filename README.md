# Sales CRM

Sales CRM is a full-stack CRM for organizing Companies, Deals, Sales Rep
ownership, collaboration, activity, and reporting. I built it with React and
TypeScript on the frontend and Express and TypeScript on the backend, using
MongoDB through Mongoose.

## Live application

- Live frontend: [https://sales-crm-frontend-eight.vercel.app](https://sales-crm-frontend-eight.vercel.app)
- Backend deployment: hosted on Render. Exact backend URL: `[FILL IN RENDER BACKEND URL]`

## Main capabilities

- Manager and Sales Rep registration, login, JWT authentication, and role-based
  access.
- Company creation, listing, details, editing, ownership assignment,
  collaborator management, soft archive, and restore.
- Deal creation and editing, server-side search and filtering, pagination,
  pipeline stages, stage history, notes, ownership reassignment, and deletion
  according to existing permissions.
- Separate Company and Deal collaborator permissions for `VIEW` and `EDIT`.
- Dashboard pipeline, weighted-value totals, stage and owner summaries,
  monthly outcomes, weekly wins, past-due alerts, and reports.
- Activity history and authenticated CSV export of visible open Deals.
- Bulk Deal reassignment and bulk stage advancement with per-Deal results.

## Technology stack

| Area | Technology |
|------|------------|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express 5, TypeScript |
| Database | MongoDB Atlas, Mongoose |
| Validation | Zod |
| Authentication | JSON Web Tokens, bcryptjs |
| Backend tests | Node test runner, Supertest, mongodb-memory-server |

## Architecture

The frontend is in `frontend/`; `frontend/src/App.tsx` contains the application
views and shared UI logic, and `frontend/src/index.css` contains the styles.
The backend is in `backend/`; routes call controllers, controllers invoke
services, and services apply authorization and database rules through Mongoose.
API requests use the `/api` prefix.

The backend validates request data, checks JWT authentication and current user
roles, and applies resource visibility rules. Company and Deal collaboration
are stored independently. Monetary Deal values remain MongoDB `Decimal128`
values and API strings, avoiding JavaScript floating-point conversion.

## Local setup

Requirements: Node.js 22.18 or newer and npm workspaces.

```sh
npm install
```

Create an environment file from your own local values. I have not included or
published credentials. The backend documentation uses these variable names:

```text
MONGODB_URI=[your MongoDB connection string]
JWT_SECRET=[your secret of at least 32 characters]
JWT_EXPIRY=[expiry in seconds, for example 3600]
MANAGER_NAME=[manager name]
MANAGER_EMAIL=[manager email]
MANAGER_PASSWORD=[manager password]
```

Provision a local Manager if needed:

```sh
npm run seed:manager
```

Start the applications in separate terminals:

```sh
npm run dev:backend
npm run dev:frontend
```

The Vite frontend normally runs at `http://localhost:5173`. The backend
normally runs at `http://localhost:3001`.

## Testing

Run the backend test suite:

```sh
npm run test:backend
```

The root workspace scripts also provide:

```sh
npm run build
npm run lint
```

Test results should be reported from the commands that were actually run.
This README does not claim an independent test pass.

## Documentation

- [Submission overview](SUBMISSION.md)
- [Project plan](docs/plan.md)
- [Architecture](docs/architecture.md)
- [Data schema](docs/schema.md)
- [Design reference](DESIGN.md)
