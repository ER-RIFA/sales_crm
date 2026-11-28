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

There are no implemented relationships or denormalized CRM data yet. A
protected request looks up the user by ID so deleted users or users whose role
no longer matches the token cannot keep using it.

## Planned models — not implemented

- **Company** — planned; no collection or fields implemented.
- **Deal** — planned; no collection or fields implemented.
- **DealActivity** — planned; no collection or fields implemented.
- **Alert** — planned; no collection or fields implemented.

No relationships among these planned models have been implemented.

## Scaling considerations

The email unique index supports account lookups and prevents duplicate
registrations. Authentication currently performs a database lookup for each
protected request to check that the user exists and their role has not changed.
At substantially higher traffic, that lookup and connection capacity would
need measurement and deliberate scaling; no cache or sharding is implemented.
