# Sales CRM — Project Submission

## Project overview

Sales CRM is a full-stack sales relationship management application for
tracking Companies, Deals, ownership, collaboration, pipeline activity, and
reports. Managers and Sales Representatives have different access levels;
Company and Deal collaboration are separately scoped and enforced by the API.

## Repository

- **GitHub:** https://github.com/ER-RIFA/sales_crm
- **Live application:** No deployment URL was verified in the repository.

## Technology stack

| Layer | Technologies |
|-------|--------------|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express 5, TypeScript |
| Database | MongoDB Atlas with Mongoose |
| Validation and security | Zod, JWT bearer authentication, bcryptjs password hashing |

## Implemented functionality

- [x] User registration and login; public registration creates Sales
  Representatives, and Managers are provisioned through a seed command.
- [x] JWT authentication and backend role/resource authorization.
- [x] Company creation, listing, detail, update, soft archive/restore, ownership
  assignment/transfer, and Company collaborators.
- [x] Deal creation, discovery, detail, update, deletion, ownership management,
  and independent Deal collaborators.
- [x] Deal lifecycle transitions, reasoned backward movement, Manager-only
  reopening, and Deal activity history and notes.
- [x] Dashboard counts, stage/owner breakdowns, UTC monthly closure totals, and
  an eight-week WON chart.
- [x] Past-due Deal alerts with owner-only persistent dismissal.
- [x] Activity feed with filters and pagination.
- [x] Bulk Deal reassignment and stage advancement with per-item outcomes.
- [x] Authenticated CSV export of visible open Deals, with CSV escaping and
  spreadsheet-formula neutralization.
- [x] Reports view reusing dashboard data and CSV export.

This checklist describes functionality present in the repository. The
original complete acceptance rubric was not available, so this is not a claim
of independent verification against every assignment requirement.

## Important technical decisions

- MongoDB Atlas and Mongoose are used as the database and data-access layer.
- Deal monetary amounts use MongoDB Decimal128 and are serialized as decimal
  strings to avoid JavaScript floating-point conversion.
- JWTs are sent as bearer tokens; authentication checks current user existence
  and role. There is no server-side token revocation or logout endpoint.
- Company and Deal collaborators use separate collections and independent
  `VIEW`/`EDIT` permissions; access does not cascade between resource types.
- Deal stage changes and relevant Deal activity are recorded transactionally.
  Bulk operations use an independent transaction per Deal.
- Past-due dismissal context is embedded in the Deal rather than stored in a
  separate Alert collection.
- Weighted pipeline value uses one centralized stage-probability map and exact
  scaled-integer arithmetic for visible open Deals and CSV export. Deal values
  remain Decimal128; the calculation does not convert monetary values to
  JavaScript `Number`. The percentages are approved project assumptions, not
  numerical requirements supplied by the assignment, and no additional
  rounding policy is applied.

## Testing status

The last confirmed backend test run in the project history was after Stage 14:
**127 passed, 0 failed, and 0 skipped**. Stages 15 and 16 did not modify
backend files. Stage 20 changes backend code and adds tests, but no later test
run is claimed. This remains the last confirmed result, not a test run
performed for Stage 20.

The new backend tests have not been executed; execution awaits explicit
authorization. No builds, typechecks, frontend tests, workspace commands, or
browser tests were run for Stage 20.

## Known limitations and unverified information

- No live deployment URL or hosting configuration was verified.
- No demo credentials are included.
- The weighted-pipeline probability percentages are explicit project
  assumptions because the assignment did not provide numerical percentages.
- The complete functional acceptance rubric was unavailable; conformance to
  requirements not represented in repository documentation could not be
  independently verified.
- Time spent and other personal retrospective responses are not recorded in
  the repository.

## Suggested next steps

After authorization, run the focused backend tests for the weighted-pipeline
calculation, dashboard visibility, and CSV export, then complete final
independent review and validation.

