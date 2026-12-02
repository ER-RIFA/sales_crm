# Architecture

## Main parts

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, and React Router. It runs
  in the browser and is deployed on Vercel.
- **Backend:** Node.js, Express 5, and TypeScript. It exposes the /api routes
  and is deployed on Render.
- **Database:** MongoDB Atlas, accessed through Mongoose models.

During local development, Vite serves the frontend on port 5173 and forwards
/api requests to the backend on port 3001. In the deployed setup, Vercel serves
the frontend and Render serves the API. The backend connects to Atlas before it
starts accepting requests and initializes the model indexes at startup.

## How a request moves through the app

For example, when a user creates a Deal:

1. A form in the Deals screen sends the Deal fields to POST /api/deals. The
   frontend includes the user's Bearer token.
2. Express parses the request and runs the route middleware. Authentication
   verifies the JWT and checks the current user and role in the database.
3. The controller validates the request with the Deal Zod schema and calls the
   Deal service.
4. The service checks permissions, confirms that the Company and Sales Rep can
   be used, stores the value as MongoDB Decimal128, and records a creation
   event in DealActivity.
5. The API returns a safe response. The frontend checks its shape and updates
   the screen.

Routes, controllers, services, and models have separate jobs: routes attach
middleware, controllers handle HTTP details, services apply business rules, and
Mongoose models read and write collections.

## Login and access

A user submits an email and password to POST /api/auth/login. The backend
compares the password with the stored bcrypt hash and returns a short-lived
HS256 JWT. The frontend keeps that token in sessionStorage and sends it with
protected requests. There is no refresh-token or server-side logout endpoint.

Authentication middleware checks the token and confirms that the account still
exists and has the same role. Services then check access to the requested
records. Managers have team-wide access. Sales Reps can see records they own or
records shared with them. A collaborator has either VIEW or EDIT permission;
Company sharing does not grant access to that Company's Deals.

## Feature organization

The frontend keeps screens under frontend/src/features/: authentication,
Companies, Deals, collaborators, dashboard, activity, reports, and alerts.
App.tsx restores the session and loads shared dashboard and alert data.
WorkspaceLayout and PrimaryNavigation provide the signed-in workspace.

The backend is divided into routes, controllers, services, models, middleware,
validators, config, errors, and types. Shared visibility rules live in the
services used by Deal and dashboard queries.

## What is included

The app includes Company and Deal management, ownership and collaboration,
Deal lifecycle and activity, search and pagination, bulk operations, CSV export,
dashboard summaries, and past-due alerts. The demo seeder is a separate command
and is not run during normal application startup.

## What is not included

There is no password reset or email verification flow, no token refresh or
server-side token revocation, and no email or webhook delivery for past-due
alerts. Activity immutability is enforced by Mongoose middleware; it is not a
database permission system that protects against a person with direct database
access.
