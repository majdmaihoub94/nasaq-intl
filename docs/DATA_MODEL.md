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

## Phase 2 relationships

```mermaid
erDiagram
  companies ||--o{ company_research_runs : researched_by
  company_research_runs ||--o{ company_research_pages : reads
  company_research_runs ||--o{ company_evidence : finds
  company_research_runs ||--o{ provider_usage : spends
  background_jobs ||--o| company_research_runs : processes
  companies ||--o{ company_intelligence : analysed_as
  companies ||--o{ company_scores : scored
  scoring_rules ||--o{ company_scores : versioned_by
```

## Phase 3 relationships

```mermaid
erDiagram
  companies ||--o{ contacts : employs
  contacts ||--o{ contact_sources : sourced_from
  companies ||--o{ contact_searches : searched_by
  contact_searches ||--o{ provider_usage : spends
  companies ||--o{ company_stage_history : moves
  companies ||--o{ outreach_drafts : drafted_for
  contacts ||--o{ outreach_drafts : addressed_to
  outreach_drafts ||--o{ outreach_history : sent_as
  companies ||--o{ tasks : needs
  contacts ||--o{ tasks : about
  organisations ||--o{ suppression_list : refuses
```

- `companies.stage` is the pipeline. `company_stage_history` records every move with who and why. `opportunities` stays unused until a company can have several deals.
- `contacts.email_status` is `verified` only with `email_check = 'valid'` and a check date. `email_origin` says whether the address was found, guessed, entered or published.
- `contacts.lawful_basis` starts as `not_assessed`. `lawful_basis_set_by` and `_at` record who decided.
- `suppression_list` values are stored lowercased and trimmed. `private.suppression_reason()` answers for a person, company and channel; a trigger on `outreach_drafts` and `outreach_history` uses it.
- `contact_searches` keeps checkpoints: `hunter_done`, the ranked Apollo candidates and those already revealed.
- Only the owner of a company, or a manager, may write its contacts, drafts and tasks. The policies call `private.can_work()`.

## Later-phase relationships

```mermaid
erDiagram
  projects ||--o{ project_companies : involves
  companies ||--o{ project_companies : participates
  projects ||--o{ project_signals : detected_by
  companies ||--o{ opportunities : has
  projects ||--o{ opportunities : prompts
  opportunities ||--o{ opportunity_stage_history : moves
  companies ||--o{ meetings : books
```

The later-phase tables exist from the first migration set so foreign keys and policies are settled. Nothing writes to these yet.

## Additions to the requested table list

| Table | Why |
|---|---|
| `company_identifiers` | Deduplication needs several domains, phones and provider ids per company. It also holds Google place ids, the only Places content Google allows us to keep |
| `company_duplicate_candidates` | Human review of uncertain matches |
| `company_research_runs`, `company_research_pages` | The research queue, with a checkpoint for each page so a retry does not pay twice |
| `discovery_run_queries` | Per-query checkpoint, cost and error, which makes runs resumable |

## Provenance and retention

- `company_evidence` holds one row per claim: field, value, source URL, retrieval date, supporting text, confidence, provider and verification status. `superseded_at` marks claims replaced by newer research. `factor` and `strength` say what a claim means for the score.
- `company_scores.breakdown` lists the evidence ids behind every point. One row per company has `is_current`.
- `company_intelligence` keeps every version, with the model and prompt version that wrote it.
- `company_research_pages.content` is third-party text. It is deleted once evidence is extracted. If research fails, the worker clears it after the retention period.
- `company_sources` records the provider, its licence note and whether export is allowed.
- `discovery_results.snippet` is third-party text. The worker clears it every six hours after the organisation's retention period (default 180 days).
- `audit_logs` is append-only for the application role.
