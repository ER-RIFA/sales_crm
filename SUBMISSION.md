# Sales CRM — Project Submission

## Project overview

I created Sales CRM as a full-stack application for managing Companies, Deals,
Sales Rep ownership, collaboration, pipeline activity, alerts, and reports.
Managers and Sales Representatives receive different capabilities, and the
backend applies those permissions to each resource.

## Live deployment

- Live frontend: [https://sales-crm-frontend-eight.vercel.app](https://sales-crm-frontend-eight.vercel.app)
- Backend: deployed on Render. Exact backend URL: `[FILL IN RENDER BACKEND URL]`
- Source repository: [https://github.com/ER-RIFA/sales_crm](https://github.com/ER-RIFA/sales_crm)

## Technology stack

| Area | Technologies |
|------|--------------|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express 5, TypeScript |
| Database | MongoDB Atlas with Mongoose |
| Security | Zod validation, JWT bearer authentication, bcryptjs password hashing |

## Implemented functionality

- Public registration creates a Sales Rep account. Login returns a JWT and
  allowlisted user profile.
- Managers and Sales Reps have separate Company and Deal access rules.
- I implemented Company creation, listing, details, updates, soft archival,
  restore, ownership assignment, and Company collaboration.
- I implemented Deal creation, discovery, details, updates, deletion,
  lifecycle transitions, reopening, notes, ownership reassignment, and Deal
  collaboration.
- The dashboard summarizes open Deals, stage and owner distribution, monthly
  closures, weekly wins, and exact weighted pipeline values.
- Past-due alerts preserve existing owner-only dismissal behavior.
- Activity history supports filtering and pagination.
- Bulk reassignment and stage operations return per-Deal outcomes.
- Reports provide visible open-Deal counts and authenticated CSV export.

## Important technical choices

- I keep Deal values as MongoDB Decimal128 and return them as decimal strings.
  Weighted calculations use exact scaled-integer arithmetic.
- JWT authentication is stateless. The client discards the token on logout.
- Company and Deal collaborator memberships are independent.
- Deal stage changes and activity are handled through the existing lifecycle
  and transaction logic.
- Past-due dismissal remains internal to a Deal and does not alter its
  timestamp or create activity.
- The probability values used by weighted pipeline calculations are approved
  project assumptions rather than numbers supplied by an external rubric.

## Setup and testing

I use npm workspaces. After configuring local environment values and installing
dependencies, I start the backend and frontend separately:

```sh
npm install
npm run dev:backend
npm run dev:frontend
npm run test:backend
```

The frontend build and lint commands are:

```sh
npm run build
npm run lint
```

I do not claim test or build results here unless they were run in the terminal
and can be reported as actual evidence.

## Known limitations

- The exact Render backend URL must be filled in because it was not present in
  the repository.
- No independent acceptance-rubric result is claimed.
