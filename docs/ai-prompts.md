# AI prompts

## Stage 1 foundation

### Prompt (abridged from the actual request)

> Set up a React + TypeScript + Vite frontend and an Express + TypeScript
> backend, add `GET /api/health`, and create a minimal Sales CRM landing page.
> Do not implement the CRM business requirements yet.

### What was generated

The Vite scaffold, npm workspaces, the Express health endpoint, a landing page,
environment examples, and local setup instructions.

### What was corrected

The Vite scaffold initially contained its generic counter, logos, and starter
content rather than the requested Sales CRM landing page. That generated
content was replaced with the requested title and running confirmation.

## Stage 2 database direction

### Prompt (earlier, superseded before implementation)

> Use PostgreSQL with Prisma ORM for Stage 2.

### What was generated

Only a read-only inspection had started; no PostgreSQL or Prisma code or
dependencies were added.

### What was corrected

The subsequent Stage 2 request explicitly replaced that direction with MongoDB
Atlas and Mongoose and prohibited PostgreSQL and Prisma. The implementation and
decision record follow the corrected request.

## Stage 2 MongoDB and authentication

### Prompt (abridged excerpt of the actual request)

> Use MongoDB Atlas, Mongoose, JWT, bcrypt or bcryptjs, and Zod. Implement the
> User model, registration, login, protected `/api/auth/me`, reusable
> authentication and role middleware, and a safe manager seed script. Test
> these flows and update the architecture, schema, decisions, AI prompt, and
> README documentation. Do not build Stage 3 CRM features or change the
> frontend foundation.

### What was generated

The Mongoose connection and User model, Zod request/environment validation,
registration and login routes, JWT middleware, role-checking middleware,
manager seed command, and isolated MongoDB integration tests. The frontend
foundation and `SUBMISSION.md` were left unchanged.

### What was corrected during verification

- The first implementation used Zod 3; `npm audit` identified a high-severity
  advisory for that version range. Zod was moved to the patched 4.6.7 release,
  the backend still type-checked, and a later `npm audit` reported zero
  vulnerabilities.
- Node 24's built-in strip-only TypeScript execution rejected a parameter
  property in `HttpError`. It was replaced with a normal class field.
- Early test runs also exposed CommonJS/ES module interop mistakes in the test
  harness. Those imports were corrected. The final backend integration run
  passed all 9 tests.

Atlas connectivity itself has not been tested because no Atlas URI or
credentials were available in the workspace.

## Stage 3A Company management

### Prompt (abridged excerpt of the approved request)

> Implement Company Management only. Companies require a name, industry,
> website, and owning Sales Rep. Managers and Sales Reps can create and edit;
> only Managers can archive and restore. Sales Reps must not access another
> Rep's private Companies. Do not implement Deals or Collaborators yet.

### What was implemented

The Company Mongoose model, strict Zod validation, protected create/list/detail
and update endpoints, Manager-only archive/restore endpoints, Sales Rep owner
scoping, Manager assignment and ownership transfer, and isolated integration
tests. Archiving sets or clears `archivedAt` and does not delete Company data.

### Deliberately deferred

Deal records and their Company relationship, deal lifecycle, and collaborator
models or APIs are not implemented in Stage 3A.

## Stage 3B Deal management

### Prompt (abridged excerpt of the approved request)

> Implement Deal Management with a required Company reference, exact
> Decimal128 monetary values, expected close date, and owning Sales Rep.
> Managers can access all Deals and assign or transfer ownership; Sales Reps
> own the Deals they create and can access only their own. Reject new or
> reassigned links to archived Companies, but preserve existing Deals and
> allow unrelated updates after archival. Do not implement lifecycle stages,
> collaborators, activity history, filtering, bulk actions, dashboards, or
> alerts yet.

### What was implemented

The Deal Mongoose model with owner and Company indexes, strict Zod request
validation, protected create/list/detail/update/delete endpoints, exact
Decimal128 string conversion, owner-scoped access, Manager assignment and
ownership transfer, and active-Company checks. Backend integration tests use
mongodb-memory-server and run alongside the existing authentication and
Company tests.

### Deliberately deferred

Deal lifecycle/stages, activity history, search/filtering, sorting, pagination,
bulk actions, CSV export, dashboards, and overdue alerts are not implemented in
Stage 3B.

## Stage 3C Collaborators

### What was implemented

Company and Deal collaboration use separate Mongoose relationship collections
with `VIEW` and `EDIT` permissions, unique resource/Sales Rep indexes, and
independent authorization. Owners and Managers manage membership; ownership
transfers remove a new owner’s collaborator record transactionally, and Deal
deletion removes associated Deal collaborators transactionally. Startup waits
for the collaborator indexes before accepting requests.

### Deliberately deferred

Deal lifecycle/stages, activity history, search/filtering, sorting, pagination,
bulk actions, CSV export, dashboards, and overdue alerts remain unimplemented.

## Stage 7A Dashboard backend

### Summary of the approved implementation prompt

The approved request was to implement the authenticated Stage 7A dashboard
backend using shared Deal visibility, open Deal metrics, UTC monthly closure
counts, and eight Monday-start weekly WON buckets. It required distinct Deal
counting per reporting period, exclusion of deleted Deals, pending weighted
pipeline while probabilities and rounding rules are unavailable, integration
tests, and documentation updates. This is a summary, not a verbatim quotation.

### What was implemented

The authenticated `GET /api/dashboard` backend endpoint, visibility-first
MongoDB aggregation, distinct historical closure metrics, zero-filled weekly
results, pending weighted-pipeline response, integration tests, and related
architecture/schema/decision documentation.

### Corrections and verification

The history lookup uses the next UTC month boundary as its exclusive upper
bound, while the weekly facet additionally limits events to the captured
request time so the current-week bucket remains partial. This preserves the
specified month interval and chart semantics. The requested backend test run
has not yet been performed; test results remain pending review.

## Stage 10A Manager Sales Rep lookup endpoint

### Prompt (actual request)

> Implement a minimal backend API to list Sales Representatives for Manager-only Company ownership assignment.
>
> Endpoint:
> GET /api/users/sales-reps
>
> Requirements:
>
> 1. Require authentication.
> 2. Require MANAGER role.
> 3. Return only users whose role is SALES_REP.
> 4. Return only safe fields: id, name, email.
> 5. Never expose passwordHash or other internal fields.
> 6. Use the existing User model, authentication middleware, authorization middleware, controller/service patterns, and error handling.
> 7. Follow the existing API response convention:
> { users: [{ id, name, email }] }
> 8. Do not add pagination or filters; this is a small internal dropdown lookup.
> 9. Return an empty array when no Sales Reps exist.
> 10. Add focused backend tests covering:
>
> - Unauthenticated request returns 401.
> - Sales Rep request returns 403.
> - Manager receives only Sales Rep accounts.
> - Manager accounts are excluded.
> - Password hashes are never returned.
> - Empty result returns { users: [] }.
>
> 1. Update relevant API documentation and docs/ai-prompts.md with the actual prompt used.
> Do not modify existing Company APIs or their behavior.
> Do not modify frontend files in this phase.
> Do not add dependencies.
>
> CRITICAL SAFETY RULES:
>
> - NEVER read, inspect, print, modify, overwrite, rename, delete, move, or otherwise access any .env file, including backend/.env and frontend/.env.
> - Never print environment variables or credentials.
> - Do not run frontend builds, tests, typechecks, or commands that may load .env files.
> - Do not perform Git operations.
> - Do not change the database architecture or introduce Prisma/PostgreSQL.
>
> After implementation, report changed files, endpoint behavior, tests added, and any limitations. Do not run tests or commands.

### What was implemented

The authenticated, Manager-only lookup returns an allowlisted list of Sales Rep
IDs, names, and email addresses, with focused tests for authorization, role
filtering, field safety, and the empty result.

### Verification

Tests and commands were not run as requested.
