# Plan

Answer each of these, in your own words.

- How did you break the work into sessions?
- What order did you build in, and why that order?
- What did you estimate versus what it actually took?
- What did you cut when you ran short?

## Stage 8 — Past-due Deal alerts

The backend phase adds authenticated past-due alert listing and owner-only
dismissal using the existing MongoDB/Mongoose Deal model and shared Deal
visibility rules. Dismissal context is embedded on the Deal and is reset only
when its expected close date or owner changes. Alert dismissal does not alter
Deal `updatedAt` or DealActivity history.

The frontend phase remains to add initial-load/tab-return refresh, a navigation
count badge, the alert list, and owner dismissal controls. It should not add
polling or a separate alert collection.
