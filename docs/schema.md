# Database schema

MongoDB stores the CRM data in collections. Mongoose models describe the
documents, validate fields, and define indexes. References between collections
use MongoDB ObjectIds. A Mongoose reference helps the application look up
related records, but it is not a foreign-key constraint: the services check
that referenced Users and Companies are valid.

## Models

### User

A User is a Manager or Sales Rep.

- name, email, passwordHash, and role are the main fields.
- Names are trimmed and limited to 100 characters. Emails are trimmed,
  lowercased, and unique. Roles are MANAGER or SALES_REP.
- passwordHash is excluded from ordinary query results. Passwords are hashed
  with bcryptjs before storage.
- createdAt and updatedAt are maintained by Mongoose.

The email has a unique index so two accounts cannot use the same normalized
address.

### Company

A Company belongs to one Sales Rep through ownerSalesRep and stores its name,
industry, website, and optional archivedAt time. It has timestamps.

Archiving sets archivedAt; restoring clears it. This does not delete the
Company or its Deals. The owner and archive state have a compound index for
common ownership queries.

### Deal

A Deal belongs to one Company and one Sales Rep owner. Its main fields are
title, value, expectedCloseDate, company, ownerSalesRep, and stage. New Deals
start at NEW.

value is stored as MongoDB Decimal128. The API accepts and returns decimal
strings. It does not convert values to JavaScript Number for totals. For the
dashboard weighted total, the service parses decimal strings into BigInt
coefficients and adds them exactly. This avoids the rounding errors that can
happen with binary floating-point arithmetic. The browser formats the returned
string for display in INR; the stored Deal does not include a currency field.

Stages are NEW, QUALIFIED, PROPOSAL, NEGOTIATION, WON, and LOST. Only adjacent
forward moves are allowed. A backward move must go back one stage and include a
reason. Closed Deals do not use ordinary stage transitions. stageBeforeClosure
stores the prior open stage so a Manager can reopen a closed Deal.

The past-due alert fields remember who dismissed an alert and the expected close
date at dismissal. pastDueContextVersion lets the service reject a stale
dismissal if the Deal changed while a request was in progress. Changing the owner
or close date clears the prior dismissal.

Indexes support owner, Company, stage, expected close date, and recent owner
updates.

### CompanyCollaborator and DealCollaborator

These collections connect one Sales Rep to one Company or Deal and store a
permission: VIEW or EDIT. Unique compound indexes prevent the same Sales Rep
from being added twice to one resource. Reverse indexes support queries by
Sales Rep.

A Deal owner remains distinct from a Deal collaborator. The owner is responsible
for the Deal and can manage collaborators. A collaborator receives only the
permission recorded on that Deal. Company and Deal collaboration are separate:
access to a Company does not automatically grant access to its Deals.

### DealActivity

A DealActivity is an append-only record linked to a Deal and the User who
performed the action. Depending on the event, it can store the old and new
stage, a reason, a note, or the previous and new owner. It has a creation time
but no update time.

The backend records Deal creation, stage changes, backward moves, reopening,
owner changes, and notes. Activity history helps explain how the current Deal
state was reached. Mongoose middleware rejects updates, replacements, deletes,
and bulk writes to this model. This protects history through the application;
someone with direct database privileges could still change collection data.

## Relationships and deletion behavior

- One User can own many Companies and Deals.
- One Company can have many Deals.
- A Company or Deal can have multiple Sales Rep collaborator records.
- A Deal can have many activity records.
- Archiving a Company leaves its Deals in place. New Deals cannot be attached to
  an archived Company, but existing Deals remain available under their normal
  access rules.
- Deleting a Deal removes its Deal collaborator records in the same transaction.
  Its activity records are not deleted; normal activity queries start from
  existing Deals, so the deleted Deal's history is not shown in the app.

MongoDB does not automatically cascade these references. The services perform
the checks and cleanup required by the application.

## Validation and limits

Zod schemas validate API input before services use it. Examples include stage
names, permission values, object IDs, date strings, Deal titles, and non-negative
decimal value strings that fit Decimal128. Deal list and activity queries cap a
page at 100 records. Bulk Deal operations accept at most 100 unique IDs.

## Practical limits

Company and Sales Rep option lists are not paginated. Deal search uses
case-insensitive substring matching and joins Company data before pagination;
this is straightforward for the current project but can become slower as the
collections grow. The dashboard also calculates pipeline totals when requested
instead of caching them.
