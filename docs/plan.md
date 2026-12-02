# Development plan

This document describes the order reflected by the project notes and current
implementation. It is not a dated work log; the repository does not record the
hours spent on each stage.

## How the work was organized

1. **Set up the frontend and API.** The React app and Express API were created
   as npm workspaces. This gave the project a place for the user interface and
   a separate place for server-side rules.
2. **Add accounts and permissions.** User records, password hashing, JWT login,
   authentication middleware, and Manager/Sales Rep roles came before the CRM
   records. Later features depend on knowing who is making each request.
3. **Build Companies and Deals.** Companies were added before Deals because
   every Deal belongs to a Company. Deal ownership and exact monetary values
   were part of the Deal model from the start.
4. **Add sharing and Deal history.** Separate collaborator records allow Company
   and Deal sharing to work independently. Lifecycle rules and activity history
   make stage and ownership changes visible.
5. **Add discovery and reporting.** Search, filters, sorting, pagination, bulk
   operations, CSV export, dashboards, and past-due alerts use the earlier
   ownership and visibility rules.
6. **Connect the user interface.** Feature screens call the API and display the
   same permissions and states enforced by the backend. The Company detail view
   also lists accessible Deals linked to that Company.
7. **Document and check the result.** The repository includes backend
   integration tests and mocked Playwright browser tests, as well as build and
   lint scripts. The demo seeder is isolated from normal app startup and targets
   sales_crm_demo_v2.

The order matters: access rules had to exist before list queries and dashboards
could return the right records; Companies had to exist before Deals could
reference them; and Deal lifecycle changes needed activity records to explain
what happened.

## Changes in direction

The project notes say that a PostgreSQL and Prisma direction was replaced by
MongoDB Atlas and Mongoose before that database implementation was built. The
current code uses MongoDB and Mongoose only.

The dashboard gained an unweighted pipeline total alongside the weighted total.
Both are returned as decimal strings; the weighted value uses stage
probabilities and the unweighted value sums open Deal values.

## Testing during development

The backend tests use Node's test runner, Supertest, and a temporary local
mongodb-memory-server instance. They do not require the hosted Atlas database.
The Playwright tests run in a browser and stub the API responses. Build,
TypeScript, and lint commands are also available in the workspace.

In the latest local verification recorded for this project, all 141 backend
tests and all 11 Playwright tests passed. Production builds and TypeScript
checks passed. Lint completed with 24 warnings in existing frontend code.

## Remaining work

- Split the large Deals and Collaborators feature components into smaller
  components and hooks.
- Consider pagination for Companies and Sales Rep option lists if those lists
  grow.
- Add password reset and email verification if the product needs account
  recovery.
- Add server-side token revocation or token refresh if the login flow needs
  those controls.
- Add email or webhook delivery if overdue alerts need to reach users outside
  the app.

Time spent was not tracked, so this plan does not estimate development hours.
