# Decisions

## Decision 1 — Database

- **Chose:** MongoDB Atlas for the Stage 2 database.
- **Rejected:** PostgreSQL as the current database choice.
- **Why:** The corrected Stage 2 specification explicitly requires MongoDB
  Atlas. The application uses MongoDB collections and Mongoose documents.
- **Later reversed:** An earlier Stage 2 instruction specified PostgreSQL and
  Prisma. It was superseded by the MongoDB + Mongoose instruction before any
  Stage 2 code was implemented.

## Decision 2 — Database integration

- **Chose:** Mongoose models and schema validation.
- **Rejected:** Prisma as the current data-access layer.
- **Why:** Mongoose is required by the corrected specification and provides
  MongoDB schema validation, timestamps, and indexes for the User collection.
- **Later reversed:** The earlier PostgreSQL + Prisma direction was replaced
  before implementation; this repository contains no Prisma or SQL migration
  artifacts.

## Decision 3 — Token handling

- **Chose:** Short-lived JWTs sent as bearer tokens in the Authorization header.
- **Rejected:** Server-side sessions and cookie-based session state for this
  Stage 2 API.
- **Why:** JWT authentication is required. Tokens expire after the configured
  `JWT_EXPIRY` (seconds); clients log out by discarding them. There is no
  revocation store or logout endpoint.

## Decision 4 — Password hashing

- **Chose:** bcryptjs with a work factor of 12.
- **Rejected:** The native `bcrypt` package.
- **Why:** bcryptjs avoids requiring a native addon build in the Windows
  development environment and remains compatible with the specified
  bcrypt-based password hashing requirement.

## Decision 5 — Request validation

- **Chose:** Zod schemas that reject unknown registration and login fields.
- **Rejected:** Silently accepting extra fields such as a client-supplied role.
- **Why:** Public registration accepts only name, email, and password, and the
  service independently assigns `SALES_REP`. Invalid input receives a clear
  validation response before a database write.

## Decision 6 — Authentication integration tests

- **Chose:** mongodb-memory-server for isolated API tests.
- **Rejected:** Requiring a developer's Atlas credentials or a separately
  installed MongoDB server to run the test suite.
- **Why:** Tests can exercise real Mongoose indexes and authentication flows
  against a temporary MongoDB instance without storing credentials. The
  downloaded MongoDB binary is test infrastructure, not an application
  dependency.

## Decision 7 — Company ownership and access

- **Chose:** Every Company has one `ownerSalesRep` reference to a `SALES_REP`
  User. Sales Reps creating a Company become its owner; Managers assign an
  existing Sales Rep and are the only role allowed to transfer ownership.
- **Chose:** Managers can access all Companies. Sales Reps can access only
  their own active Companies; inaccessible IDs return 404 to avoid exposing
  whether another user's Company exists.
- **Why:** This enforces the Stage 3A ownership and privacy requirements in the
  backend rather than trusting client-side filtering.

## Decision 8 — Company archival

- **Chose:** Soft archival with nullable `archivedAt`; archive and restore
  endpoints are Manager-only and idempotent.
- **Chose:** Managers can list and read archived Companies. Sales Rep access
  is limited to active owned Companies.
- **Why:** Archival is reversible and does not delete Company data or cascade
  to Deal records.

## Decision 9 — Deal ownership and Company relationship

- **Chose:** Every Deal references exactly one Company and one owning
  `SALES_REP` User. Sales Reps automatically own Deals they create; Managers
  assign a valid Sales Rep at creation and are the only users who can transfer
  existing Deal ownership.
- **Chose:** Managers can access all Deals. Sales Reps can access Deals they
  own or on which they have Deal collaboration; VIEW and EDIT collaborators
  can read, and only EDIT collaborators can update ordinary business fields.
  Only a Deal owner or a Manager can delete it.
- **Why:** Ownership and access are enforced by the backend on list, detail,
  update, and delete operations rather than by client-side filtering.

## Decision 10 — Deal money and archived Companies

- **Chose:** Store monetary values as MongoDB Decimal128, accept and return
  decimal strings, and avoid JavaScript `Number` conversion.
- **Chose:** New or reassigned Deals may reference only active Companies.
  Sales Reps may use only Companies they own; Managers may use any active
  Company. Existing Deals remain accessible after archival, and unrelated
  Deal updates remain possible.
- **Why:** Decimal128 preserves monetary precision, while soft Company
  archival must not modify or destroy existing Deal records.

## Decision 11 — Independent collaborator relationships

- **Chose:** Store Company and Deal collaborator memberships in separate
  `CompanyCollaborator` and `DealCollaborator` collections with `VIEW` or
  `EDIT` permissions and unique resource/Sales Rep indexes.
- **Chose:** Owners and Managers manage membership; Managers have full access,
  VIEW collaborators can read, and EDIT collaborators can read and update
  ordinary fields. Only Managers transfer ownership, and only Deal owners or
  Managers delete Deals.
- **Chose:** Collaborator access never cascades between Companies and Deals.
  Non-Managers cannot access archived Companies.
- **Why:** Separate relationships provide explicit access scope and prevent
  accidental disclosure through the Company–Deal relationship. Transactions
  keep ownership changes and Deal deletion consistent with relationship
  cleanup; startup waits for unique indexes before serving requests.

## Decision 12 — Dashboard historical closure counting

- **Chose:** Count distinct Deal IDs per outcome per UTC month and per week,
  using `STAGE_CHANGED` DealActivity records whose destination is `WON` or
  `LOST`. Reopening is not a closure; a later closure can count in a later
  reporting period.
- **Rejected:** Counting raw closure activity events as dashboard totals.
- **Why:** Repeated closure events for the same Deal within one reporting
  period should not inflate dashboard deal counts. Counting distinct Deals
  per period also keeps monthly outcome totals and weekly won buckets
  consistent with the dashboard's metric descriptions.

## Decision 13 — Past-due Deal alerts

- **Chose:** A Deal becomes past due at the start of the UTC calendar day
  after its expected close date. Deals due today are not overdue. Missing
  legacy stages are treated as `NEW`; `WON` and `LOST` are closed.
- **Chose:** Reuse the shared Deal visibility rules for listing: Managers see
  all eligible Deals, and Sales Reps see owned or Deal-collaborated Deals
  (VIEW or EDIT). Company-only collaboration grants no Deal visibility.
- **Chose:** Store dismissal context on Deal as internal owner and expected
  close date fields instead of creating an Alert collection or DealActivity
  event. Only the current owner can dismiss; dismissal is idempotent and does
  not change Deal `updatedAt`.
- **Chose:** Track dismissal-context mutations with an internal monotonic
  `pastDueContextVersion`, defaulting to zero for new and legacy Deals.
  Increment it for each update that actually changes the expected close date
  or owner; do not increment it for no-op updates, dismissals, or stage changes.
- **Chose:** Clear dismissal only when expected close date or owner actually
  changes, including ordinary edits, Manager transfers, and bulk
  reassignment. Closing removes the alert; reopening preserves a matching
  dismissal. Deletion removes the embedded state.
- **Why:** The embedded context persists across refreshes and is naturally
  removed with the Deal. Binding it to the relevant owner/date makes old
  dismissals ineffective after meaningful changes without resetting on
  no-op updates or reopening.

## Decision 14 — Weighted pipeline probabilities

- **Chose:** Use fixed stage probabilities of `NEW` 10%, `QUALIFIED` 25%,
  `PROPOSAL` 50%, `NEGOTIATION` 75%, `WON` 100%, and `LOST` 0% for weighted
  Deal values.
- **Important distinction:** These percentages are approved project
  assumptions for this implementation. The assignment did not numerically
  specify stage probabilities.
- **Chose:** Keep the probability map and exact decimal calculation centralized
  and reuse them for the dashboard's visible open-pipeline total and the
  streamed CSV's stage-weighted value. The dashboard total and CSV include
  open Deals only; `WON` and `LOST` are excluded from those results.
- **Why:** Deal values remain MongoDB Decimal128, but Decimal128 arithmetic has
  34 significant digits; multiplying or summing valid values can exceed that
  precision and round. The service streams Decimal128 values as decimal
  strings and uses scaled `BigInt` arithmetic to preserve the exact result
  without converting monetary values to JavaScript `Number`. Weighted values
  are computed at request time and are not persisted on Deal documents.
