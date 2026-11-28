# Architecture

## Current components

- **Frontend:** React, TypeScript, Vite, and Tailwind CSS. It remains a small
  landing page and runs independently from the backend during development.
- **Backend:** Node.js and Express 5 with TypeScript. It exposes health,
  authentication, and Company REST endpoints.
- **Database:** MongoDB Atlas, accessed through Mongoose. The backend reads its
  connection string from `MONGODB_URI` and does not listen for requests until
  MongoDB and the User email index are ready.

The frontend's Vite development server proxies `/api` requests to the backend.
The backend validates request bodies with Zod, hashes passwords with bcryptjs,
and signs JWTs with the configured secret. Authentication middleware verifies
the signature and expiry, confirms the user still exists with the same role,
and places the user ID and role on the Express request.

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

## Company access and archival

The protected Company endpoints support create, list, detail, update, archive,
and restore operations. Sales Reps automatically own companies they create;
Managers must assign an existing Sales Rep when creating one. Managers can
transfer ownership, while Sales Reps cannot. Managers can access all companies,
including archived companies. Sales Reps can access only their own active
companies; inaccessible company IDs return 404.

Archival is soft: only a Manager can set or clear `archivedAt`. It does not
delete company data or cascade to other collections. Deals and collaborator
relationships are not implemented yet.

## Running and configuration

The frontend and backend run as separate npm workspaces for local development.
The backend needs `MONGODB_URI`, `JWT_SECRET`, and `JWT_EXPIRY` from its
environment. An Atlas URI, hosting setup, and production deployment are not
stored in this repository.

## Stage 3A boundary

Company management is available through the backend API. Deal management,
collaborators, deal activity, alerts, analytics, CSV export, and a production
login UI remain unimplemented. The frontend foundation is unchanged.
