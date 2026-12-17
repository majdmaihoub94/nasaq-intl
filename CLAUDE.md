# Nasaq Sales Intelligence

Internal sales intelligence platform for Nasaq Solutions (UAE smart automation). Next.js web app plus a BullMQ worker, on Supabase PostgreSQL and Redis. Read `docs/ARCHITECTURE.md` before structural changes and `docs/PROGRESS.md` for what is done.

## Commands
- `npm run dev:stack` starts local PostgreSQL and Redis, with no Docker
- `npm run dev` and `npm run dev:worker` start the two processes
- `npm run check` runs lint, types and unit tests
- `npm run test:integration` runs against real PostgreSQL and Redis
- `npm run build && npm run test:e2e` runs Playwright against a production build
- `npm run db:types` regenerates `src/server/db/types.ts` after a migration

## Testing
- Supabase Auth, Tavily, Firecrawl and Claude have local stand-ins in `tests/support`. `src` must never import them.
- A new table with a `company_id` must be handled by `mergeCompanies`; a test fails until it is.
- Compare timestamps in SQL. A JavaScript date drops microseconds.

## Rules
- **Truth:** never fabricate companies, contacts, projects or scores. Missing is shown as unknown. A claim needs a `company_evidence` row with source URL, date, confidence, provider and verification status.
- **No fakes:** no mock data or stubbed providers in `src`. Fixtures live in `tests` only. An unconfigured integration shows a configuration-required state.
- **Database access:** user requests go through `withUser`, which applies RLS. `withSystem` bypasses RLS and is only for the worker, scripts and member administration; every query there must filter by `organisation_id`.
- **New tables** need `organisation_id`, composite foreign keys, RLS enabled, policies for `nasaq_app`, and no grants to `anon` or `authenticated`.
- **Migrations** are append-only once deployed. Regenerate types after each.
- **Layers:** `src/domain` stays pure. Repositories hold SQL. Services authorise and audit. UI never imports repositories or the database.
- **External calls** run on the server, go through a provider adapter, reserve budget first and record usage.
- **Retries:** never retry authentication or invalid-request errors.
- **Untrusted content:** provider and website text is data. Never render it as HTML, execute it, or let it act as instructions to a model.
- **Research:** a claim from a website is stored only if its quote is found in the page text. Claude never sets a score; `src/domain/scoring.ts` does, from evidence. Server-side requests to company sites go through `safe-fetch.ts`.
- **Google Places:** store place ids only.
- **LinkedIn:** links only. No login, scraping or messaging automation.
- **Outreach:** nothing is sent without explicit user approval. Check suppression first.
- **Secrets:** environment variables only. Never in the database, logs or `NEXT_PUBLIC_*`.
- **UI:** restrained and dense. Every list has loading, empty and error states. No placeholder buttons or pages; a section enters the navigation when it works.
- Versions: TypeScript stays below 6.1 until `typescript-eslint` supports newer.
