# Progress

Updated 17 December 2026.

| Phase | Status |
|---|---|
| 1. Foundation and discovery | Built, tested and deployed on Railway |
| 2. Company intelligence | Built and tested locally. Not deployed |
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

## Phase 2

All eight deliverables are implemented: Firecrawl, website research, extraction with Claude, evidence management, classification, scoring, the company profile and the research queue.

| Criteria | Tests |
|---|---|
| Every displayed fact links to evidence | `tests/unit/research.test.ts`, `tests/e2e` |
| Instructions in a page change nothing | `tests/unit/research.test.ts`, `tests/integration/research.test.ts`, `tests/e2e` |
| SSRF protection | `tests/unit/research.test.ts` |
| The same evidence gives the same score | `tests/unit/scoring.test.ts`, `tests/integration/research.test.ts` |
| Budgets, retries without paying twice, cancellation, refusals | `tests/integration/research.test.ts` |

## Not yet verified


- A live Supabase project: real tokens, invitation emails and the session pooler. Tests use a local stand-in that signs real ES256 tokens.
- A live Tavily search: result quality, and how well the relevance rules fit real UAE results.
- Live Firecrawl and Claude requests. Both adapters follow the official documentation and are tested only against local stand-ins, so the quality and cost of real research are unknown.
- The default research budgets. Adjust them after the first ten or so real companies.

## Known limits

- Research needs a company website. Directories and social profiles are not read.
- A quote proves that a page says something, not that it is true.
- Text inside images and PDF files is not read.
- Changing a company's segment does not rewrite its advice. Research it again.
- Campaign names come from page titles, so some companies show their domain with "name not established" until someone edits them or Phase 2 researches them.
- A crash between Tavily's answer and the database commit repeats that one search. Budgets count both.
- Members belong to one organisation at a time.
- Companies cannot be exported. Sources already record whether their licence allows it.

## Decisions waiting for Nasaq

1. Legal advice on UAE telemarketing and data protection rules before Phase 3 sends anything. See [COMPLIANCE.md](COMPLIANCE.md).
2. Supabase region and data residency.
3. Tavily, Firecrawl and Anthropic plans, and the budgets to go with them.
4. A native speaker's review of the Arabic keywords.
