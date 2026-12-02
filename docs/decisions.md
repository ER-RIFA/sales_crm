# Technical decisions

These notes explain choices visible in the code. Where the repository does not
show that an alternative was formally tested, alternatives are described as
other possible approaches, not as experiments that were performed.

## MongoDB with Mongoose

**Decision:** Store data in MongoDB Atlas and access it through Mongoose models.

**Why:** The current project requirements use MongoDB. Mongoose gives the API
schemas, model queries, timestamps, and index definitions in the TypeScript
backend.

**Another option:** A relational database such as PostgreSQL could represent
these relationships with foreign keys. The project notes record that the earlier
PostgreSQL/Prisma direction was replaced before implementation.

**Trade-off:** MongoDB references do not enforce foreign keys. The services
must check that related users and Companies exist.

## React frontend and Express API

**Decision:** Keep the browser interface and API as separate applications.

**Why:** React components organize the screens, while Express routes handle
server requests and business rules. They can be developed and deployed
separately, and the frontend talks to the backend through /api requests.

**Another option:** A server-rendered application could combine page rendering
with server requests. This project uses a client-side React app instead.

**Trade-off:** The browser and API need matching contracts, and the deployed
frontend must be able to reach the backend.

## JWT authentication

**Decision:** Use short-lived HS256 JWTs as Bearer tokens.

**Why:** Login can return a token for the React app to send with later requests.
The API verifies it and checks the user's current database account and role.

**Another option:** Server-side sessions could keep authentication state on the
server and support revocation.

**Trade-off:** There is no refresh or server-side logout endpoint. Logging out
removes the token from sessionStorage, and it remains usable until its
expiry unless the account or role check rejects it.

## Separate roles, ownership, and collaborators

**Decision:** Keep the MANAGER and SALES_REP roles, record one owner on each
Company and Deal, and store collaborators in separate collections.

**Why:** The role controls team-wide access. Ownership identifies the person
responsible for a record. Collaborator records grant another Sales Rep VIEW or
EDIT access without changing the owner. Company and Deal access remain separate.

**Another option:** Collaborators could be stored as arrays on each Company or
Deal, or Company access could imply Deal access.

**Trade-off:** Separate collections make the permission checks explicit but
require extra queries and cleanup when ownership changes or a Deal is deleted.

## Decimal-safe Deal values

**Decision:** Store Deal values as MongoDB Decimal128 and pass them through
the API as strings. Use BigInt coefficient-and-scale arithmetic for dashboard
pipeline totals.

**Why:** JavaScript Number uses binary floating-point and can represent some
decimal fractions only approximately. Keeping decimal values as strings and
integer coefficients avoids those errors in the stored values and sums.

**Another option:** The app could convert values to Number for calculations,
which is simpler but can introduce rounding errors.

**Trade-off:** The decimal helper is more code than ordinary arithmetic. The
browser formats the string for display; it does not calculate the pipeline
total.

## Append-only Deal activity

**Decision:** Record Deal events as separate DealActivity documents and reject
changes to those documents through Mongoose middleware.

**Why:** Each record can show who performed an action and when, along with the
relevant stage, reason, note, or owner details. Keeping events separate makes
the history readable without replacing the Deal's current state.

**Another option:** Store only the current Deal and omit the event history.

**Trade-off:** Activity records take extra storage and the middleware protects
writes made through Mongoose, not direct privileged database access.
