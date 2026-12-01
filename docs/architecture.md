# Architecture

## Current components

- **Frontend:** React, TypeScript, Vite, and Tailwind CSS. The authenticated
  Dashboard, Companies, Deals, Pipeline, Collaborators, Activity, and Reports
  views are implemented, including past-due alert navigation and display.
- **Backend:** Node.js and Express 5 with TypeScript. It exposes health,
  authentication, Company, Deal, collaborator, dashboard, and past-due alert
  REST endpoints.
- **Database:** MongoDB Atlas, accessed through Mongoose. The backend reads its
  connection string from `MONGODB_URI` and does not listen for requests until
  MongoDB is connected and the User, Deal, DealActivity, CompanyCollaborator,
  and DealCollaborator model indexes are initialized.

The frontend's Vite development server proxies `/api` requests to the backend.
The backend validates request bodies with Zod, hashes passwords with bcryptjs,
and signs JWTs with the configured secret. Authentication middleware verifies
the signature and expiry, confirms the user still exists with the same role,
and places the user ID and role on the Express request.

## Code organization

- `frontend/src/main.tsx` mounts the React application; `App.tsx` contains the
  application shell, navigation, and CRM views, while `index.css` contains
  application styles.
- `backend/src/app.ts` configures Express and mounts routes. Backend source is
  organized into `routes/`, `controllers/`, `services/`, `models/`,
  `middleware/`, `validators/`, and shared `types/`.
- The root npm project uses `frontend` and `backend` workspaces.

## Representative request flow: login

1. The client sends email and password to `POST /api/auth/login`.
2. Zod validates and normalizes the email.
3. The auth service loads the user and compares the password with its bcrypt
   hash.
4. On success, the backend returns a short-lived bearer JWT and an allowlisted
   user profile. The password hash is not selected by default or serialized.
5. A subsequent `GET /api/auth/me` request sends that token in the
   `Authorization: Bearer ...` header. Middleware verifies it and checks the
   user's current database role before returning the safe profile.

Tokens are stateless; there is no logout endpoint or server-side token
revocation. A client logs out by discarding its token, which becomes invalid
after its configured expiry.

## Sales Rep ownership options

`GET /api/users/sales-reps` requires authentication and the `MANAGER` role. It
returns `{ users: [{ id, name, email }] }`, containing only users whose role is
`SALES_REP`. Manager accounts and internal fields such as password hashes are
not returned. The endpoint has no pagination or filters and returns
`{ users: [] }` when no Sales Reps exist.

## Company access and archival

The protected Company endpoints support create, list, detail, update, archive,
and restore operations. Sales Reps automatically own companies they create;
Managers must assign an existing Sales Rep when creating one. Managers can
transfer ownership, while Sales Reps cannot. Managers can access all companies,
including archived companies. Sales Reps can access their own active Companies
and active Companies on which they are collaborators; inaccessible company IDs
return 404.

Company membership is available through
`GET /api/companies/:companyId/collaborators`,
`POST /api/companies/:companyId/collaborators`, and
`DELETE /api/companies/:companyId/collaborators/:salesRepId`. Listing is
available to users who can access the Company; only Managers and the Company
owner can manage membership or retrieve the scoped eligible Sales Rep options
from `GET /api/companies/:companyId/collaborator-options`. That response
excludes the owner and current collaborators. Non-Managers cannot access
archived Companies, including through collaboration endpoints.

Archival is soft: only a Manager can set or clear `archivedAt`. It does not
delete company data or cascade to other collections.

## Company and Deal collaboration

The protected Deal endpoints are `POST /api/deals`, `GET /api/deals`,
`GET /api/deals/:dealId`, `PATCH /api/deals/:dealId`, and
`DELETE /api/deals/:dealId`. A Deal references exactly one Company and one
owning Sales Rep. Sales Reps become owners of Deals they create; Managers must
assign a valid Sales Rep and are the only users who can transfer ownership.
Managers can access every Deal, while Sales Reps can access Deals they own or
collaborate on. VIEW collaborators can read and EDIT collaborators can read
and update ordinary business fields. Company collaboration does not grant Deal
visibility. Only the owner or a Manager can delete a Deal.

Deal monetary values are stored as MongoDB Decimal128 and accepted/returned as
decimal strings, without conversion through JavaScript `Number`. Requests use
strict Zod validation. Reps can create or reassign Deals only to active
Companies they own; Managers can use any active Company. Archiving a Company
does not modify its Deals. Existing Deals remain accessible after archival,
and unrelated Deal updates remain allowed; new or reassigned Company
references to archived Companies are rejected.

Company and Deal collaboration use independent `CompanyCollaborator` and
`DealCollaborator` collections. Each membership references one resource and
one Sales Rep, and stores a `VIEW` or `EDIT` permission. Owners and Managers
manage membership; Managers have full access, VIEW collaborators can read, and
EDIT collaborators can read and update ordinary business fields. Only Managers
can transfer ownership, and only Deal owners or Managers can delete Deals.
Deal membership is listed, added, and removed through the corresponding
`/api/deals/:dealId/collaborators` routes. Only Managers and Deal owners can
retrieve `GET /api/deals/:dealId/collaborator-options`; its safe Sales Rep
results exclude the Deal owner and existing collaborators. The global
`GET /api/users/sales-reps` directory remains Manager-only.
Transferring ownership removes the new owner’s existing collaborator record in
the same transaction and records an `OWNER_REASSIGNED` activity with the
authenticated Manager and previous/new owners. Former owners receive no
implicit collaboration access.

`POST /api/deals/:dealId/notes` appends one `NOTE_ADDED` activity for Managers,
Deal owners, and EDIT collaborators; VIEW collaborators receive 403, while
unrelated users retain the inaccessible-Deal 404 response. Its strict request
body accepts a nonempty trimmed note. The single insert does not require a
transaction. `GET /api/deals/:dealId/activity` uses the existing Deal read
permissions, including VIEW collaborators, and returns activities ordered by
ascending `createdAt` with `_id` as the tie-breaker. Both responses explicitly
serialize an allowlist of activity fields, and expose actor information only
as `{ id, name }`.

The Activity module uses `GET /api/deals/activity` for a paginated global
history. Its aggregation applies the same Manager/owner/Deal-collaborator
visibility stages before Deal title or ID filters, activity-type filtering,
chronological ordering, counting, and pagination. Results are ordered by
ascending activity timestamp and `_id`, and include only safe activity fields,
the accessible Deal title and ID, its owner ID, and Company name. Company
collaboration alone never grants activity access. The query accepts an optional
event type, exact Deal ID, title search, page, and page size; page size is
capped at 100.
The frontend Activity navigation provides type and Deal title/ID filters,
Load More pagination, and a link from each event to the existing Deal detail
view.

`GET /api/deals` is the server-side Deal discovery list. It supports
case-insensitive substring search across Deal titles and Company names, filters
for Company, stage, and owner, sorting by value, expected close date, or last
update, and page-based pagination. Defaults are page 1, 25 results per page,
and `updatedAt` descending; page size is capped at 100. A matching total is
computed after visibility and all search/filter conditions but before
pagination. Managers see all Deals; Sales Reps see Deals they own or
collaborate on, including VIEW collaborators. Company collaborator access
does not grant Deal access. Results include safe Deal fields and the related
Company name only, with `_id` as a deterministic sort tie-breaker.

The Pipeline frontend groups Deals into the six lifecycle stages using this
same discovery endpoint, requesting one server-paginated page per stage with a
per-stage Load More control for subsequent pages. Search, Company, owner, and
sort filters are sent to the server. Selecting a card opens the existing Deal
detail view, where lifecycle transitions continue to use the stage API and its
existing permission checks.

Bulk operations use `POST /api/deals/bulk/reassign` and
`POST /api/deals/bulk/stage`. Reassignment is Manager-only; stage advancement
uses the existing EDIT access and lifecycle-transition checks. Requests contain
1–100 unique Deal IDs. The service processes them in order, giving each Deal an
independent transaction and returning a result for every item plus success and
rejection counts. A failure rolls back only its own Deal update/activity/
collaborator cleanup; other completed items remain committed. The maximum batch
size bounds transaction count and request work.

`GET /api/deals/export.csv` streams open Deals from MongoDB using the same
Manager/owner/Deal-collaborator visibility as discovery. It excludes `WON` and
`LOST`, treats a missing legacy stage as `NEW`, and does not infer access from
Company collaboration. CSV text is quoted and escaped, and user-controlled
text that could be interpreted as a spreadsheet formula is prefixed safely.
Decimal128 values are emitted as strings without JavaScript `Number`
conversion. The stream includes a `stageWeightedValue` column calculated with
the shared exact decimal helper. It uses scaled `BigInt` arithmetic because
MongoDB Decimal128 multiplication is limited to 34 significant digits and can
round some otherwise valid Deal values. The project probability assumptions
are documented in `docs/decisions.md`; the assignment did not specify
numerical probabilities.

The Reports navigation reuses `GET /api/dashboard` for the authorized open
Deal count and weighted total and `GET /api/deals/export.csv` for downloads; it
does not duplicate Deal queries, calculate weights, or generate CSV in the
browser. The CSV response's content type, header, and optional filename are
checked before download, and failed downloads can be retried.

`GET /api/dashboard` is an authenticated, read-only endpoint backed by a
dedicated dashboard service. It reports the visible open Deal count and
breakdowns by stage and owner, the weighted open-pipeline total as
`weightedPipelineValue: { value: <decimal string> }`, current-month WON and
LOST totals, and an eight-week WON chart. The service applies the shared Deal
visibility pipeline before its aggregation facets and correlated DealActivity
lookups. Managers see all Deals; Sales Reps see owned Deals and Deals with
VIEW or EDIT Deal collaboration. Company-only collaboration grants no Deal
visibility, and Company archival does not remove existing Deals. Deleted Deals
are excluded, including their retained activity history, because historical
lookups start from the visible Deal set.

The shared `weightedPipeline` service holds the single stage probability map
and exact scaled-`BigInt` decimal calculation. For the dashboard it streams
the Decimal128 values from a visibility-scoped MongoDB aggregation cursor
after excluding `WON` and `LOST`, then sums the exact results. CSV export uses
the same calculation while streaming its rows. This avoids Decimal128
arithmetic's 34-significant-digit rounding limit; no Deal value is converted
to JavaScript `Number`, and no additional rounding rule is applied. Missing
legacy stages use the existing `NEW` fallback. The probability percentages
are approved project assumptions, not numerical percentages specified by the
assignment.

Reporting uses UTC. Monthly closure totals use the current month's half-open
calendar interval from the first day at 00:00 UTC through (but not including)
the first day of the next month. The weekly chart has exactly eight consecutive
Monday-start UTC buckets, including the current partial week, with empty
weeks zero-filled. Closure counts use `STAGE_CHANGED` activities whose
`toStage` is `WON` or `LOST`, and count distinct Deal IDs per outcome/month or
per week. Reopening does not count; a later closure may count again in its
later reporting period. Weighted pipeline calculation is separate from these
historical closure metrics and does not change their counting rules.

## Past-due Deal alerts

`GET /api/alerts/past-due` and
`POST /api/alerts/past-due/:dealId/dismiss` require authentication. The list
uses the shared Deal visibility rules before filtering: Managers see all
qualifying Deals, while Sales Reps see owned Deals and Deals with VIEW or EDIT
Deal collaboration. Company-only collaboration grants no Deal visibility.
Archived Companies do not hide their existing Deals.

A Deal is open unless its stage is `WON` or `LOST`; a legacy Deal without a
stage is treated as `NEW`. It becomes past due at 00:00 UTC on the calendar day
after its expected close date. Therefore Deals due today are not yet past due.
The list captures one request time and returns a count matching the returned
safe alert fields.

Dismissal is stored on the Deal in internal `pastDueDismissedBy` and
`pastDueDismissedForExpectedCloseDate` fields. Only the current Deal owner can
dismiss an open, past-due alert; Manager role or collaborator access does not
grant dismissal permission. Repeating a dismissal is idempotent and does not
change the Deal's `updatedAt` or append a DealActivity. Changing the expected
close date or owner clears dismissal context only when that value actually
changes, including transactional Manager updates and bulk reassignment. A
closed Deal is omitted; reopening it retains a matching dismissal. Deleting a
Deal removes the embedded dismissal state with it.

Company and Deal access checks are independent: Company collaboration does not
grant access to its Deals, and Deal collaboration does not grant access to the
associated Company. Non-Managers cannot access archived Companies, including
through Company collaboration. Collaborator collections have unique
resource/Sales Rep indexes, initialized before the application starts
accepting requests.

## Running and configuration

The frontend and backend run as separate npm workspaces for local development.
The backend requires `MONGODB_URI` and `JWT_SECRET`. `JWT_EXPIRY` is optional
and defaults to 3600 seconds. An Atlas URI, hosting setup, and production
deployment are not stored in this repository.

## Deal lifecycle and implemented operations

Company, Deal, collaborator management, and dashboard analytics are available
through the backend API. Deal stage transitions record activity in the same
transaction as the conditional stage update, and Deal creation activity is
transactional.
Managers can reopen closed Deals by restoring the stored pre-closure stage;
the reopening update and `DEAL_REOPENED` activity are transactional. Alerts
are implemented as authenticated backend endpoints with owner-only persistent
dismissal. The CSV export, Reports view, bulk Deal operations, and weighted
pipeline calculation are implemented. The Dashboard and past-due alert
interfaces are implemented.
