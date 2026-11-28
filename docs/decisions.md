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
  to future Deal records. Deal and collaborator behavior will be implemented
  in later stages.
