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
