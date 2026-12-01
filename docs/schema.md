# Schema

## Implemented model

Mongoose `ref` values identify ObjectId relationship targets; they are not
database foreign-key constraints. Services validate referenced records and
roles where required.

### User collection

| Field | Mongoose type | Constraints and purpose |
|-------|---------------|-------------------------|
| `name` | String | Required, trimmed, 1–100 characters |
| `email` | String | Required, trimmed, lowercased, format-validated, unique index |
| `passwordHash` | String | Required; bcryptjs hash only; excluded from queries by default |
| `role` | String enum | Required; `MANAGER` or `SALES_REP`; defaults to `SALES_REP`; public registration always sets `SALES_REP` |
| `createdAt` | Date | Added by Mongoose timestamps |
| `updatedAt` | Date | Added by Mongoose timestamps |
| `_id` | ObjectId | Added by MongoDB/Mongoose |

Mongoose schema validation is the model-level guard. Zod validates API input
before database operations, including password length and unknown fields. Email
uniqueness is enforced by a MongoDB unique index; duplicate-key errors are
returned as HTTP 409. `User.init()` waits for that index before the API starts.
Safe API responses are built from an explicit field allowlist.

Protected requests look up the user by ID so deleted users or users whose role
no longer matches the token cannot keep using it.

### Company collection

| Field | Mongoose type | Constraints and purpose |
|-------|---------------|-------------------------|
| `name` | String | Required and trimmed |
| `industry` | String | Required and trimmed |
| `website` | String | Required and trimmed; URL format is validated at the API boundary |
| `ownerSalesRep` | ObjectId reference | Required `User` reference; service validation requires the referenced user to have role `SALES_REP` |
| `archivedAt` | Date or null | Defaults to null while active; set when a Manager archives the company |
| `createdAt` | Date | Added by Mongoose timestamps |
| `updatedAt` | Date | Added by Mongoose timestamps |
| `_id` | ObjectId | Added by MongoDB/Mongoose |

The `{ ownerSalesRep: 1, archivedAt: 1 }` index supports the Sales Rep
ownership and active-company query. Managers can access all companies,
including archived ones. Sales Reps can access their own active Companies and
active Companies on which they are collaborators; inaccessible and missing
company IDs both return 404.

Sales Rep-created companies are assigned to that Sales Rep. Managers must
provide a valid Sales Rep owner on creation and are the only users who can
transfer an existing company. Archiving only changes `archivedAt`; it does not
delete company data or cascade to other collections.

### Deal collection

| Field | Mongoose type | Constraints and purpose |
|-------|---------------|-------------------------|
| `title` | String | Required and trimmed |
| `value` | Decimal128 | Required; API accepts and returns decimal strings |
| `expectedCloseDate` | Date | Required; API accepts an ISO date-time |
| `ownerSalesRep` | ObjectId reference | Required `User` reference; service validation requires the referenced user to have role `SALES_REP` |
| `company` | ObjectId reference | Required reference to exactly one Company |
| `stage` | String enum | Required; one of `NEW`, `QUALIFIED`, `PROPOSAL`, `NEGOTIATION`, `WON`, or `LOST`; defaults to `NEW` |
| `stageBeforeClosure` | String enum or null | Defaults to null; stores the Deal stage immediately before it is closed as `WON` or `LOST`; cleared after reopening |
| `pastDueDismissedBy` | ObjectId reference or null | Internal dismissal context; records the owner identity for which a past-due alert was dismissed |
| `pastDueDismissedForExpectedCloseDate` | Date or null | Internal dismissal context; records the expected close date for which the alert was dismissed |
| `pastDueContextVersion` | Number | Required non-negative safe integer; defaults to `0`, including for legacy documents |
| `createdAt` | Date | Added by Mongoose timestamps |
| `updatedAt` | Date | Added by Mongoose timestamps |
| `_id` | ObjectId | Added by MongoDB/Mongoose |

The `{ ownerSalesRep: 1 }`, `{ company: 1 }`, and `{ stage: 1 }` indexes
support owner-scoped Deal lists, Company relationship lookups, and stage
queries. Managers can access every Deal. Sales Reps can read Deals they own or
collaborate on; EDIT collaborators can also update ordinary business fields.
Company collaboration alone grants no Deal visibility. Reps become owners
when they create Deals; Managers must assign a valid Sales Rep and are the
only users who can transfer ownership. Only the owner or a Manager can delete.
Manager ownership reassignment updates the owner, removes the incoming owner's
collaborator membership, and records an `OWNER_REASSIGNED` activity in one
transaction. The former owner is not automatically added as a collaborator.
Reassigning to the current owner remains valid and does not create a
reassignment activity. Closed Deals remain eligible for ownership reassignment.

Deal requests are validated with strict Zod schemas. Monetary values must be
decimal strings that MongoDB Decimal128 can represent; conversion to JavaScript
`Number` is avoided, and API responses serialize Decimal128 using its exact
string representation. Creating or reassigning a Deal requires an active
Company. Reps can use only Companies they own; Managers can use any active
Company. Existing Deals remain accessible after Company archival, and updates
that do not change the Company remain allowed. Company archival does not
modify or delete Deals.

The `pastDueDismissed*` fields and `pastDueContextVersion` are internal-only:
Deal create/update request schemas do not accept them, and ordinary Deal API
responses do not serialize them. Dismissal fields default to null and the
context version defaults to zero for new documents; missing versions on legacy
documents are treated as zero. Each update that actually changes
`expectedCloseDate` or `ownerSalesRep` clears both dismissal fields and
increments the version once. Same-value updates do neither. Manager transfers
and bulk reassignment use the shared transactional update path. Dismissal,
stage changes, closing, and reopening do not increment the version.

Stage changes use `PATCH /api/deals/:dealId/stage`; ordinary Deal updates cannot
modify lifecycle fields. Allowed forward transitions are `NEW → QUALIFIED`,
`QUALIFIED → PROPOSAL`, `PROPOSAL → NEGOTIATION`, and
`NEGOTIATION → WON` or `LOST`. Allowed backward transitions are
`QUALIFIED → NEW`, `PROPOSAL → QUALIFIED`, and
`NEGOTIATION → PROPOSAL`; each requires a non-empty reason. Same-stage,
non-adjacent, invalid, and transitions from `WON` or `LOST` are rejected.
Ordinary Deal fields remain editable on closed Deals. Stage-transition activity
is recorded transactionally. Only Managers can reopen a `WON` or `LOST` Deal
through `POST /api/deals/:dealId/reopen`. Reopening restores the valid,
non-closed stage stored in `stageBeforeClosure`; the client cannot choose the
destination. The field is cleared after reopening, and the Deal update and
`DEAL_REOPENED` activity are committed in the same transaction. Missing,
invalid, or closed stored stages are rejected rather than guessed.

Deal notes are added through `POST /api/deals/:dealId/notes`. The request body
contains only a nonempty, trimmed `note`; Managers, Deal owners, and EDIT
collaborators may add one. Each request appends one `NOTE_ADDED` DealActivity
with the authenticated actor and Deal ID, and unrelated activity metadata is
null. VIEW collaborators and unrelated users cannot add notes. Activity history
is available through `GET /api/deals/:dealId/activity` to all users with Deal
read access, including VIEW collaborators. It is returned in ascending
`createdAt`, then `_id` order. Both endpoints serialize activity fields from an
explicit allowlist, and actor data contains only `id` and `name`.

The Activity module uses `GET /api/deals/activity` with optional `type`,
`dealId`, `search`, `page`, and `pageSize` query parameters. The endpoint
applies Deal visibility before filtering, sorting, counting, and pagination.
Managers see activity for all Deals; Sales Reps see only activity for owned or
Deal-collaborated Deals. Search matches Deal titles, and exact Deal ID filters
for an accessible Deal without revealing whether inaccessible Deals exist.
Results are ordered by ascending activity timestamp and `_id`, with a default
page size of 25 and a maximum of 100. The response includes the same safe
activity fields plus the accessible Deal title, owner ID, and Company name.

`GET /api/deals` lists Deals accessible to the authenticated viewer across
Companies. Optional query parameters are `search` (case-insensitive substring
across Deal title and Company name), `companyId`, `stage`, `ownerSalesRepId`,
`sortBy` (`value`, `expectedCloseDate`, or `updatedAt`), `sortOrder` (`asc` or
`desc`), `page`, and `pageSize`. Defaults are page 1, page size 25, sort by
`updatedAt` descending; page size is capped at 100. Sorting uses `_id` as an
ascending tie-breaker. The response is `{ deals, pagination: { page, pageSize,
total, totalPages } }`; each Deal retains the safe Deal fields and includes
only the associated Company name as `companyName`. Visibility is applied
before the remaining filters and the matching total is counted before
pagination. Managers see all Deals; Sales Reps see Deals they own or
collaborate on, including VIEW collaborators. Company collaboration alone
does not grant Deal visibility.

Bulk Deal operations are available through `POST /api/deals/bulk/reassign`
(Manager only) and `POST /api/deals/bulk/stage` (existing Deal EDIT access).
Reassignment accepts `{ dealIds, ownerSalesRepId }`; stage advancement accepts
`{ dealIds, stage }`. Each strict request accepts 1–100 unique Deal IDs and
returns `{ results, summary: { successCount, rejectionCount } }`. Results stay
in request order and identify each Deal with `dealId` and `status`; successful
items include `changed` and a safely serialized `deal`, while rejected items
include an error `statusCode` and message. Reassignment validates one Sales Rep
for the batch; each Deal update, incoming-owner
collaborator cleanup, and `OWNER_REASSIGNED` activity are committed in that
Deal's own transaction. Assigning the current owner is a successful no-op and
does not create activity. Stage advancement applies the existing forward
transition rules and commits the stage update and `STAGE_CHANGED` activity in
one transaction per Deal. A failed item is rolled back without discarding other
items' successes.

`GET /api/deals/export.csv` streams only open Deals visible to the authenticated
user. Managers can export every open Deal; Sales Reps can export owned Deals and
Deals on which they are collaborators. Company collaboration alone does not
grant export access. Closed `WON` and `LOST` Deals are excluded; a legacy Deal
without a stage is treated as `NEW`. The CSV contains Deal ID, title, Company
name, owner ID, stage, exact Decimal128 value, stage-weighted value, and
expected close date. Text cells are CSV-escaped and neutralized against
spreadsheet formula injection. The stage-weighted field uses the centralized
exact decimal calculation and approved project assumptions documented in
`docs/decisions.md`; the assignment did not specify numerical percentages.

### Dashboard endpoint

`GET /api/dashboard` requires authentication and returns:

- `generatedAt` and `timezone: "UTC"`.
- `openDeals: { count, byStage, byOwner }`, including all four open stages
  (`NEW`, `QUALIFIED`, `PROPOSAL`, `NEGOTIATION`) with zero-count buckets.
  A missing legacy Deal stage is treated as `NEW`. Owner entries expose only
  `ownerSalesRepId`, `ownerName`, and `count`; missing or deleted User records
  have a null name, and a missing owner reference has null ID and name.
- `weightedPipelineValue: { value }`, where `value` is the exact decimal string
  for the weighted total of visible open Deals only. An empty open pipeline
  returns `"0"`.
- `dealsWonThisMonth` and `dealsLostThisMonth`, counted from qualifying
  DealActivity events in the current UTC calendar month using
  `[monthStart, nextMonthStart)`.
- `dealsWonPerWeek`, exactly eight consecutive Monday-start UTC buckets,
  including the current partial week and zero-filled weeks.

The dashboard service starts its Deal aggregation with the shared Deal
visibility stages before its facets and historical activity lookup. Managers
see all Deals. Sales Reps see Deals they own or on which they have a VIEW or
EDIT Deal collaborator relationship. Company-only collaboration does not
grant Deal visibility, and Company archival does not exclude existing Deals.
Historical activity is correlated to this visible Deal stream, so Deals
deleted from the Deal collection and their retained activities are excluded.
The weighted total is calculated at request time; no weighted value is stored
on Deal documents and no schema migration is required.

Historical closure events are `STAGE_CHANGED` activities with `toStage` equal
to `WON` or `LOST`; reopen, backward-stage, note, and Deal `updatedAt` changes
do not count. Counts deduplicate Deal IDs per outcome per month and per week,
so repeated closures in a period count once. A Deal may count again in a later
period after it is reopened and closed again. Weighted pipeline totals use the
shared exact decimal calculation and do not alter historical closure counting.

### Past-due alert endpoints

`GET /api/alerts/past-due` requires authentication and returns
`{ generatedAt, count, alerts }`. `generatedAt` is the captured request time in
UTC. Each alert contains only `dealId`, `title`, `expectedCloseDate`, `stage`,
and `ownerSalesRepId`; `count` is the number of returned alerts. A Deal is
eligible when it is open and its expected close date is before the start of
today in UTC. Missing legacy stage is treated as `NEW`. The shared Deal
visibility stages run before eligibility filters. Archived Companies do not
exclude their Deals.

`POST /api/alerts/past-due/:dealId/dismiss` is idempotent and returns HTTP 204
when successful. Only the current Deal owner may dismiss, and the Deal must
still be open and overdue. The atomic update checks the owner, expected close
date, stage, and exact `pastDueContextVersion`, treating a missing legacy
version as zero. A concurrent date or owner change invalidates the snapshot
even if that value later changes back. Mongoose timestamps are disabled for
this operation. Reopening does not clear dismissal context; changing the
expected close date or owner does. Deleting the Deal removes its embedded
state. Dismissals are not DealActivity events.

### Collaborator collections

| Collection | Fields | Indexes |
|------------|--------|---------|
| `CompanyCollaborator` | Required `company` reference, required `salesRep` User reference, required `permission` enum (`VIEW` or `EDIT`), `createdAt`, `updatedAt` | Unique `{ company: 1, salesRep: 1 }`; lookup `{ salesRep: 1, company: 1 }` |
| `DealCollaborator` | Required `deal` reference, required `salesRep` User reference, required `permission` enum (`VIEW` or `EDIT`), `createdAt`, `updatedAt` | Unique `{ deal: 1, salesRep: 1 }`; lookup `{ salesRep: 1, deal: 1 }` |

These collections are the source of truth for membership; no collaborator
arrays are embedded in Company or Deal documents. Only active Company
collaborators can access a Company as non-Managers. Deal and Company
collaboration are independent and do not cascade through the Deal's Company
reference. Membership updates and duplicate prevention rely on transactions
and the unique compound indexes. Database startup waits for both indexes.

### DealActivity collection

| Field | Mongoose type | Constraints and purpose |
|-------|---------------|-------------------------|
| `deal` | ObjectId reference | Required; references a Deal |
| `actor` | ObjectId reference | Required; references a User |
| `type` | String enum | Required; `DEAL_CREATED`, `STAGE_CHANGED`, `STAGE_MOVED_BACK`, `DEAL_REOPENED`, `OWNER_REASSIGNED`, or `NOTE_ADDED` |
| `fromStage` | String enum or null | Optional Deal stage; defaults to null |
| `toStage` | String enum or null | Optional Deal stage; defaults to null |
| `reason` | String or null | Optional reason; defaults to null |
| `note` | String or null | Optional note; defaults to null |
| `previousOwner` | ObjectId reference or null | Optional User reference; defaults to null |
| `newOwner` | ObjectId reference or null | Optional User reference; defaults to null |
| `createdAt` | Date | Added by Mongoose timestamps; no `updatedAt` |
| `_id` | ObjectId | Added by MongoDB/Mongoose |

Indexes `{ deal: 1, createdAt: 1 }` and `{ deal: 1, type: 1, createdAt: 1 }`
support chronological activity retrieval and filtering by activity type.
Database startup waits for both indexes.

DealActivity is append-only through the Mongoose model: saving an existing
document, query update/replacement/delete operations, document `updateOne()`
and `deleteOne()`, and model `bulkWrite()` are rejected by middleware. Model
creation and insertion remain available.
This is a Mongoose-level protection boundary, not database-level immutability:
direct MongoDB driver or raw collection operations, other clients, and
administrative database access can bypass these hooks. Future activity services
must use model creation and must not expose raw collection mutation.
The notes endpoint performs a single activity insertion without a transaction;
it does not expose activity update or delete operations.

## Alert storage

No separate Alert collection is used. Dismissal context is embedded in the
Deal document; no alert fields are exposed through ordinary Deal responses.

Deal stage transitions are available through a dedicated API path with
adjacency and backward-reason validation. Successful stage changes record
`STAGE_CHANGED` or `STAGE_MOVED_BACK` activity in the same transaction as the
conditional Deal update. The update compares against the stage used for
validation, and a stale transition does not create an activity. Deal creation
activity is also recorded transactionally. Manager reopening and past-due
alert listing/dismissal are implemented; alert dismissals do not modify this
append-only activity history.

## Scaling considerations

The email unique index supports account lookups and prevents duplicate
registrations. Authentication currently performs a database lookup for each
protected request to check that the user exists and their role has not changed.
Company and Deal list queries apply owner and collaborator visibility for Sales
Reps; Company queries also account for archive state.
At substantially higher traffic, lookup and connection capacity would need
measurement and deliberate scaling; no cache or sharding is implemented.
