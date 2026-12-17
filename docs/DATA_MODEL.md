# Data model

Every business table carries `organisation_id`. Child tables reference parents with `(organisation_id, parent_id)`, so cross-organisation links are impossible.

## Phase 1 relationships

```mermaid
erDiagram
  organisations ||--o{ organisation_members : has
  profiles ||--o{ organisation_members : joins
  roles ||--o{ organisation_members : grants
  organisations ||--o{ customer_segments : configures
  customer_segments ||--o{ segment_keywords : has
  customer_segments ||--o{ discovery_campaigns : targets
  discovery_campaigns ||--o{ discovery_runs : executes
  discovery_runs ||--o{ discovery_run_queries : plans
  discovery_runs ||--o{ discovery_results : yields
  discovery_results }o--o| companies : resolves_to
  companies ||--o{ company_identifiers : identified_by
  companies ||--o{ company_locations : located_at
  companies ||--o{ company_sources : found_in
  company_sources ||--o{ company_evidence : supports
  companies ||--o{ company_evidence : claims
  companies ||--o{ company_duplicate_candidates : compared
  background_jobs ||--o| discovery_runs : processes
  provider_configurations ||--o{ provider_usage : limits
  discovery_runs ||--o{ provider_usage : spends
```

## Later-phase relationships

```mermaid
erDiagram
  companies ||--o{ company_intelligence : analysed_as
  companies ||--o{ company_scores : scored
  scoring_rules ||--o{ company_scores : versioned_by
  companies ||--o{ contacts : employs
  contacts ||--o{ contact_sources : sourced_from
  projects ||--o{ project_companies : involves
  companies ||--o{ project_companies : participates
  projects ||--o{ project_signals : detected_by
  companies ||--o{ opportunities : has
  projects ||--o{ opportunities : prompts
  opportunities ||--o{ opportunity_stage_history : moves
  companies ||--o{ outreach_drafts : drafted_for
  outreach_drafts ||--o{ outreach_history : sent_as
  companies ||--o{ activities : logs
  companies ||--o{ tasks : needs
  companies ||--o{ meetings : books
```

The later-phase tables exist from the first migration set so foreign keys and policies are settled. Nothing in Phase 1 writes to them except `activities` and the default row in `scoring_rules`.

## Additions to the requested table list

| Table | Why |
|---|---|
| `company_identifiers` | Deduplication needs several domains, phones and provider ids per company. It also holds Google place ids, the only Places content Google allows us to keep |
| `company_duplicate_candidates` | Human review of uncertain matches |
| `discovery_run_queries` | Per-query checkpoint, cost and error, which makes runs resumable |

## Provenance and retention

- `company_evidence` holds one row per claim: field, value, source URL, retrieval date, supporting text, confidence, provider and verification status.
- `company_sources` records the provider, its licence note and whether export is allowed.
- `discovery_results.snippet` is third-party text. The worker clears it every six hours after the organisation's retention period (default 180 days).
- `audit_logs` is append-only for the application role.
