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

## Planned models — not implemented

- **Deal** — planned; no collection or fields implemented.
- **DealActivity** — planned; no collection or fields implemented.
- **Alert** — planned; no collection or fields implemented.

Deals, deal ownership, deal lifecycle, and collaborator relationships have not
been implemented. A future Deal must reference one Company; archiving a Company
must preserve any such Deal and its reference.

## Scaling considerations

The email unique index supports account lookups and prevents duplicate
registrations. Authentication currently performs a database lookup for each
protected request to check that the user exists and their role has not changed.
Company list queries are scoped by owner and archive state for Sales Reps.
At substantially higher traffic, lookup and connection capacity would need
measurement and deliberate scaling; no cache or sharding is implemented.
