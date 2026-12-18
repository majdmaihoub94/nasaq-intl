# Architecture

Nasaq Sales Intelligence is one codebase that deploys as two processes: a Next.js web app and a background worker. They share PostgreSQL (Supabase) and Redis.

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| W[Web: Next.js]
  W -->|sign-in, token checks| A[Supabase Auth]
  W -->|role nasaq_app, RLS applies| P[(Supabase PostgreSQL)]
  W -->|dispatch job id| R[(Redis / BullMQ)]
  R --> K[Worker: Node.js]
  K -->|owner connection, org filter in code| P
  K -->|HTTPS, metered| T[Tavily]
  K -->|HTTPS, metered| F[Firecrawl]
  K -->|HTTPS, metered| C[Claude]
  K -->|robots.txt only, public addresses only| S[Company websites]
```

## Layers

| Layer | Location | May import | Responsibility |
|---|---|---|---|
| User interface | `src/app`, `src/components` | services, domain | Rendering, forms, server actions |
| Application services | `src/server/services` | repositories, domain, queue | Authorisation, transactions, audit, use cases |
| Repositories | `src/server/repositories` | db, domain | SQL only. Always takes a transaction |
| Providers | `src/server/providers` | domain | One adapter per external API behind a common interface |
| Queue | `src/server/queue` | db | Durable jobs, dispatch, rate limiting |
| Worker | `src/worker` | services, repositories, providers | Job handlers and scheduling |
| Domain | `src/domain` | nothing outside domain | Pure rules: normalisation, deduplication, query planning, relevance, cost, claim checking, scoring |

Sales workflow and analytics arrive in later phases as further modules in `domain` and `services`. They do not need new processes.

## Decisions

### 1. The browser never talks to the database
Supabase exposes tables in `public` through its Data API. We revoke every privilege from `anon` and `authenticated`, so the publishable key reaches Auth and nothing else. The server connects over PostgreSQL and, for each request, opens a transaction that runs `SET LOCAL ROLE nasaq_app` and sets `app.user_id` and `app.org_id`. Row Level Security policies are written for `nasaq_app`.

Consequences: RLS is enforced on every user request, multi-step operations are real transactions, and there is no second access path that skips the service layer. The cost is that Supabase client-side queries and Realtime are unavailable, so live progress uses polling.

### 2. Authorisation is checked twice
Services check a permission matrix (`src/server/auth/permissions.ts`) and return a clear refusal. RLS enforces the same boundary in the database, so a missed check in code cannot leak or change another organisation's rows. Composite foreign keys `(organisation_id, id)` stop a row from referencing a parent in another organisation.

### 3. PostgreSQL owns job state, Redis only delivers
A job is inserted into `background_jobs` in the same transaction as the work that needs it. After commit its id is pushed to BullMQ. If Redis is down the row stays `queued`, and the worker's sweeper dispatches it later. Redis can be wiped without losing work.

### 4. Discovery runs are resumable
A run is expanded into `discovery_run_queries` rows before any money is spent. The results, the settled credits and the query's completion commit together. A retry continues with the queries that are still pending. If the process dies between the provider responding and that commit, the query runs again and costs again; the first reservation stays counted, so budgets over-count rather than under-count.

### 5. Budgets are reserved before each call
`reserveUsage` locks the provider's configuration row, adds up usage for the day, the month and the campaign's day, and inserts a reservation or refuses. Concurrent workers cannot overspend together. Days and months follow Asia/Dubai time.

### 6. Only certain matches merge automatically
The same canonical domain or the same licensed provider identifier is the same company. So is an incoming record with the same name and phone and no website of its own. Any other phone or name match creates a pending duplicate for a person to resolve. See `src/domain/companies/dedupe.ts`.

### 7. Imports and campaigns share one pipeline
URL imports, CSV imports and provider searches all produce `discovery_results` and go through the same ingestion service. Deduplication, provenance and partial failure behave the same for all of them.

### 8. Names are claims, not facts
A name taken from a search result's page title is stored as unverified evidence with its source URL and date. When no name can be established the company shows its domain and is marked "name not established".

### 9. Firecrawl reads pages, we read only robots.txt
Pages are fetched by Firecrawl, outside our network. The worker requests one thing itself, `robots.txt`, because Firecrawl does not document that it honours it for single pages. That request (`src/server/providers/web/safe-fetch.ts`) resolves the name first, refuses private and reserved addresses, connects to the address it checked, and repeats the check on every redirect. A page that lands on another domain is discarded.

### 10. A model may quote, not decide
Website text is untrusted, and no filter reliably finds every injected instruction. So the design limits what a fooled model could do:

- It has no tools. Page text arrives as data in a tool result, never in the instructions.
- It returns a fixed structure. Each claim carries a quote, and code drops the claim if the quote is not in that page's text, or if a phone or email is not in the quote.
- Claims from a page with text aimed at AI tools are kept at low confidence, count at most half, and never fill in the company record. The profile says so.
- Advice may cite only evidence numbers it was given. Statements without a citation are dropped.

This does not prove a claim is true. A website can lie about itself, so claims stay "not verified" until a person checks them.

### 11. Scores come from rules, not from a model
`src/domain/scoring.ts` is a pure function of current evidence and a versioned rule set. Each score stores its rule version and the evidence behind every point. Unknown and confirmed negative both give no points, but they are shown differently and only unknown lowers coverage. Disputed evidence is ignored. A new rule version recalculates every score in the background.

### 12. New research replaces old claims, not people's judgement
Claims from the previous research are marked superseded, not deleted. A claim that comes back keeps its verified or disputed status. Evidence entered by a person is never replaced.

### 13. One person works a company
Contacts, drafts, outreach and tasks need the company's owner, or a manager. The first salesperson to act on an unowned company takes it in the same transaction, with a conditional update, so two people acting at once cannot both win. A colleague is told who owns it. The database policies enforce the same rule.

### 14. The app drafts, people send
Nothing leaves the app. A draft is approved explicitly, then sent from the salesperson's own account and recorded. Suppression is checked by the service, for a readable message, and by a trigger, so no code path can skip it. Calls can be recorded only in calling hours.

### 15. Claude drafts from evidence
A draft request gets the same protection as advice: evidence arrives as data, the answer has a fixed shape, and code discards a draft that contains a figure, address or link found neither in the evidence it cites nor in the details it was given.

## Request and job flow for a campaign

```mermaid
sequenceDiagram
  participant U as Salesperson
  participant W as Web
  participant D as PostgreSQL
  participant Q as Redis
  participant K as Worker
  participant T as Tavily
  U->>W: Run campaign
  W->>D: Insert run, queries, job (one transaction)
  W->>Q: Push job id
  K->>Q: Take job
  loop each pending query
    K->>D: Reserve credits or stop
    K->>T: Search
    K->>D: Results, settled credits, query done
  end
  K->>D: Ingest results, deduplicate, finish run
  U->>W: Page polls progress
```

## Research flow

1. Check the Claude budget, then `robots.txt`.
2. Ask Firecrawl for the site's links (1 credit) and choose pages by usefulness, up to the limit in Settings.
3. Read each page (1 credit). Each page commits on its own, so a retry does not buy it twice.
4. Search public sources with Tavily (3 credits): mentions from the last year anywhere except the company's site, then its social media. Code keeps only results that name the company or its domain. Excerpts are stored as pages of kind `web_mention` or `social`. LinkedIn results are kept as links and their text is dropped. A failed or unaffordable search leaves the research to the website. `searched_at` stops a retry from paying again.
5. Claude extracts claims from the website and the excerpts together. Code checks them, stores evidence and deletes the page text in one transaction.
6. Recalculate the score. Claims from public sources are stored with origin `public_web`, at medium confidence at most, and never fill in the company's name, segment, emirate or contact details.
7. Claude writes the advice in Arabic from the stored evidence only, weighing recent public evidence above undated website text. If this step fails, the evidence and score remain and the research ends as partial.

## Contact search flow

1. Hunter's domain search (1 request). Personal addresses are stored, generic ones skipped. Checkpoint.
2. Apollo's free people search, by the segment's job titles. Candidates are ranked, decision-makers with an address first. Checkpoint.
3. Reveal up to the organisation's limit, one at a time, each with its own checkpoint.
4. Rescore, move the company to "Contact identified", and record the result. A provider that fails leaves the search partial with what the other found.

## Failure handling

| Failure | Behaviour |
|---|---|
| 401/403 from a provider | No retry. Job goes to dead letter and the provider is suspended until an admin re-enables it |
| 400/422 | That query fails, no retry, the run continues and ends as partial |
| 429 | Wait for `Retry-After`, then retry with backoff |
| 432/433 (plan limit) | No retry. Provider suspended. The run keeps what it found and ends as partial, or failed if it found nothing |
| 5xx, 434, network, timeout | Exponential backoff with jitter, up to 4 attempts, then dead letter |
| Budget reached | Run stops as partial. Provider resumes when the day or month rolls over |
| User cancels | Current request is aborted, completed queries are kept |
