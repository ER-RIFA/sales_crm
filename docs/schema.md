# Schema

## Implemented model

### User collection

| Field | Mongoose type | Constraints and purpose |
|-------|---------------|-------------------------|
| `name` | String | Required, trimmed, 1–100 characters |
| `email` | String | Required, trimmed, lowercased, format-validated, unique index |
| `passwordHash` | String | Required; bcryptjs hash only; excluded from queries by default |
| `role` | String enum | Required; `MANAGER` or `SALES_REP`; public registration always sets `SALES_REP` |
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
| `website` | String | Required, URL-validated, and trimmed |
| `ownerSalesRep` | ObjectId reference | Required; references a `User` whose role is `SALES_REP` |
| `archivedAt` | Date or null | Null while active; set when a Manager archives the company |
| `createdAt` | Date | Added by Mongoose timestamps |
| `updatedAt` | Date | Added by Mongoose timestamps |
| `_id` | ObjectId | Added by MongoDB/Mongoose |

The `{ ownerSalesRep: 1, archivedAt: 1 }` index supports the Sales Rep
ownership and active-company query. Managers can access all companies,
including archived ones. Sales Reps can access only their own active companies;
inaccessible and missing company IDs both return 404.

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
| `ownerSalesRep` | ObjectId reference | Required; references a `User` whose role is `SALES_REP` |
| `company` | ObjectId reference | Required; references exactly one Company |
| `createdAt` | Date | Added by Mongoose timestamps |
| `updatedAt` | Date | Added by Mongoose timestamps |
| `_id` | ObjectId | Added by MongoDB/Mongoose |

The `{ ownerSalesRep: 1 }` and `{ company: 1 }` indexes support owner-scoped
Deal lists and Company relationship lookups. Sales Reps can read and update
only their own Deals. Managers can access every Deal. Reps become owners when
they create Deals; Managers must assign a valid Sales Rep and are the only
users who can transfer ownership. Only the owner or a Manager can delete.

Deal requests are validated with strict Zod schemas. Monetary values must be
decimal strings that MongoDB Decimal128 can represent; conversion to JavaScript
`Number` is avoided, and API responses serialize Decimal128 using its exact
string representation. Creating or reassigning a Deal requires an active
Company. Reps can use only Companies they own; Managers can use any active
Company. Existing Deals remain accessible after Company archival, and updates
that do not change the Company remain allowed. Company archival does not
modify or delete Deals.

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

## Planned models — not implemented

- **DealActivity** — no collection or fields implemented.
- **Alert** — no collection or fields implemented.

Deal lifecycle/stages, activity history, and alerts have not been implemented.

## Scaling considerations

The email unique index supports account lookups and prevents duplicate
registrations. Authentication currently performs a database lookup for each
protected request to check that the user exists and their role has not changed.
Company and Deal list queries are scoped by owner for Sales Reps; Company
queries also account for archive state.
At substantially higher traffic, lookup and connection capacity would need
measurement and deliberate scaling; no cache or sharding is implemented.
