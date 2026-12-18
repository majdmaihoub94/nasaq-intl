# Implementation plan

Each phase ends with a working, tested product. A phase is complete when every criterion below passes.

## Phase 1: Foundation and discovery

| # | Deliverable | Acceptance criteria |
|---|---|---|
| 1 | Authentication | Unauthenticated requests go to sign-in. Members sign in with the email and password an admin gave them. Users without a membership see a clear refusal |
| 2 | Organisation and roles | Admin, manager and salesperson permissions are enforced in services and by RLS. Admins add members with a password, change roles, reset passwords and deactivate. The last admin cannot be removed |
| 3 | Migrations | All requested tables exist with keys, indexes and RLS. Migrations apply to an empty database and a second run changes nothing |
| 4 | Segments | 20 starting segments with English and Arabic keywords, all editable |
| 5 | Campaigns | Create, edit, estimate, run, cancel, pause and schedule. Spending limits hold |
| 6 | Tavily | Real adapter, metered, with classified errors. Without a key the UI says configuration is required |
| 7 | URL and CSV import | Column mapping, row-level errors, partial success |
| 8 | Company database | Search, filters, sorting, pagination, bulk assignment, profile with sources and evidence |
| 9 | Deduplication | Same domain never creates a second company, even concurrently. Uncertain matches wait for review |
| 10 | Worker | Progress, cancellation, retry with backoff, dead letter, replay, recovery when Redis was down |
| 11 | Usage tracking | Every provider call has a usage row. Budgets stop further calls |

## Phase 2: Company intelligence
Firecrawl research, structured extraction with Claude, evidence management, classification, deterministic versioned scoring, full profile, research queue.
**Accept when:** every displayed fact links to evidence; injected instructions in a page change nothing; SSRF tests pass; the same evidence always gives the same score.

## Phase 3: Sales workflow
Contacts, Apollo and Hunter, email verification, LinkedIn search links, pipeline, tasks, outreach drafts, mobile workflow.
**Accept when:** suppressed contacts cannot be drafted to; guessed emails are never shown as verified; two salespeople cannot work the same company unknowingly.

## Phase 4: Project intelligence
Public project monitoring, signals, stage classification, company links, alerts.
**Accept when:** completed and historical projects never appear as new; automation need and contractor status stay questions unless sourced.

## Phase 5: Integrations and optimisation
Places lookup, Gmail, Calendar, route planning, analytics, calibration.
**Accept when:** no Places content other than place ids is stored; every rate shows its denominator.
