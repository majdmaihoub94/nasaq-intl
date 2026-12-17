# Progress

Updated 17 December 2026.

| Phase | Status |
|---|---|
| 1. Foundation and discovery | Built and tested locally. Not deployed |
| 2. Company intelligence | Not started |
| 3. Sales workflow | Not started |
| 4. Project intelligence | Not started |
| 5. Integrations and optimisation | Not started |

## Phase 1

All eleven deliverables in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) are implemented. The acceptance criteria are covered by tests:

| Criteria | Tests |
|---|---|
| Sign-in, roles, isolation between organisations, last admin | `tests/integration/security.test.ts`, `tests/e2e` |
| Migrations on an empty database, and again | `tests/integration/security.test.ts` |
| Segments, campaigns, estimates, schedules, limits | `tests/unit/discovery.test.ts`, `tests/integration/worker.test.ts`, `tests/e2e` |
| Tavily requests, errors and cost | `tests/unit/providers.test.ts` (local stand-in) |
| Imports, duplicates, merging | `tests/integration/companies.test.ts`, `worker.test.ts`, `tests/e2e` |
| Retry, cancel, dead letter, replay, Redis outage, shutdown | `tests/integration/worker.test.ts` |

## Not yet verified

These need accounts that were not available:

- A live Supabase project: real tokens, invitation emails and the session pooler. Tests use a local stand-in that signs real ES256 tokens.
- A live Tavily search: result quality, and how well the relevance rules fit real UAE results.
- A Railway deployment, including `railway config plan`.

## Known limits

- Campaign names come from page titles, so some companies show their domain with "name not established" until someone edits them or Phase 2 researches them.
- A crash between Tavily's answer and the database commit repeats that one search. Budgets count both.
- Members belong to one organisation at a time.
- Companies cannot be exported. Sources already record whether their licence allows it.

## Decisions waiting for Nasaq

1. Legal advice on UAE telemarketing and data protection rules before Phase 3 sends anything. See [COMPLIANCE.md](COMPLIANCE.md).
2. Supabase region and data residency.
3. Tavily plan, and the budgets to go with it.
4. A native speaker's review of the Arabic keywords.
