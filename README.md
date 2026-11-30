# Sales CRM

Stage 1 establishes the frontend and backend foundations. CRM business features
will be added in later stages.

## Requirements

- Node.js 22.18 or newer
- npm 10 or newer

## Local setup

From the repository root:

1. Install workspace dependencies:

   ```sh
   npm install
   ```

2. Copy the example environment files:

   ```powershell
   Copy-Item frontend\.env.example frontend\.env
   Copy-Item backend\.env.example backend\.env
   ```

   On macOS or Linux, use `cp frontend/.env.example frontend/.env` and
   `cp backend/.env.example backend/.env`.

3. Start the backend in one terminal:

   ```sh
   npm run dev:backend
   ```

4. Start the frontend in another terminal:

   ```sh
   npm run dev:frontend
   ```

   Open the URL printed by Vite (normally <http://localhost:5173>). The
   frontend's `/api` requests are proxied to the backend at
   <http://localhost:3001>.

The backend health check is available at <http://localhost:3001/api/health>.
The frontend and backend can also be started independently with
`npm run dev --workspace frontend` and `npm run dev --workspace backend`.

## Checks

- `npm run build` builds both workspaces.
- `npm run lint` runs the frontend linter.
- `npm run test:backend` runs backend authentication, Company, Deal, and
  collaborator tests using a temporary MongoDB replica set.

## Stage 2 backend setup

The backend requires MongoDB Atlas and the following environment variables.
Create a cluster and database user in Atlas, allow your development machine in
Atlas Network Access, then copy Atlas's application connection string into
`MONGODB_URI`. URL-encode reserved characters in the database user's password.
Do not commit the resulting `.env` file.

1. Copy the backend example file:

   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```

2. Edit `backend\.env` and replace the `MONGODB_URI` placeholder. Generate a
   JWT secret with:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   Put the generated value in `JWT_SECRET`. `JWT_EXPIRY` is in seconds and
   defaults to one hour. Set `MANAGER_NAME`, `MANAGER_EMAIL`, and
   `MANAGER_PASSWORD` to the initial manager's credentials; never put real
   values in `.env.example` or commit `.env`.

3. Build and type-check the frontend, backend, and backend tests:

   ```sh
   npm run build
   ```

4. Run the authentication integration tests:

   ```sh
   npm run test:backend
   ```

   The first run downloads a MongoDB binary for mongodb-memory-server. These
   tests do not use or validate your Atlas cluster.

5. Create the initial manager once the Atlas settings are configured:

   ```sh
   npm run seed:manager
   ```

   The seed is idempotent and does not print the manager's password.

6. Start the backend and frontend in separate terminals:

   ```sh
   npm run dev:backend
   npm run dev:frontend
   ```

The backend will not start listening until it connects to MongoDB and initializes
the unique User email index. Authentication endpoints are `POST /api/auth/register`,
`POST /api/auth/login`, and `GET /api/auth/me`. Registration always creates a
sales representative; protected Company and Deal endpoints expect a bearer
token from login. Company and Deal API behavior is documented in
[`docs/architecture.md`](docs/architecture.md).

Managers can retrieve safe Sales Rep options for Company ownership through
`GET /api/users/sales-reps`; see the architecture documentation for details.
