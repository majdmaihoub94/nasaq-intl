# Progress

Updated 18 December 2026.

| Phase | Status |
|---|---|
| 1. Foundation and discovery | Built, tested and deployed on Railway |
| 2. Company intelligence | Built, tested and deployed |
| 3. Sales workflow | Built and tested locally. Not deployed. Waits for counsel, see below |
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

## Phase 3

All eight deliverables are implemented: contacts, Apollo and Hunter, email checks, LinkedIn search links, the pipeline, tasks, outreach drafts and a phone-first Today page.

| Criteria | Tests |
|---|---|
| Suppressed contacts cannot be drafted to, approved or recorded, in the service and in the database | `tests/integration/sales.test.ts` |
| Guessed emails are never shown as verified; only a dated check of our own verifies | `tests/unit/sales.test.ts`, `tests/integration/sales.test.ts` |
| Two salespeople cannot work the same company unknowingly, even at the same moment | `tests/integration/sales.test.ts` |
| Calling hours, lawful basis, approval before sending, personal data search and deletion | `tests/integration/sales.test.ts` |
| Contacts merge with their company; drafts follow the kept person | `tests/integration/sales.test.ts`, `companies.test.ts` |

The app sends nothing. A salesperson approves a draft, sends it from their own email, phone or LinkedIn, and records what happened.

## Design and Arabic

- The interface uses the Nasaq logo colours (navy and teal) on soft white cards. Shared parts live in `src/components/app/page.tsx` and the theme in `src/app/globals.css`.
- A company page is split into tabs: Overview, Contacts and outreach, Scores and evidence, Research and sources, Activity. Next step and Tasks stay beside them. The open tab is kept in the address (`?tab=`), and a link to evidence opens its tab.
- The header has an English and Arabic switch, kept in a cookie. Arabic turns the whole layout right to left and translates every page: sign-in, Today, companies, the company page, pipeline, discover, import, research and settings.
- Translations live in `src/lib/i18n/ar.ts`, keyed by the English text, with a glossary at the top so the same idea always takes the same Arabic word. Counted nouns take the Arabic form their number needs (شركة واحدة، شركتان، 3 شركات). A word with two meanings in English has a context key, such as "High|confidence".
- Messages from the server and worker, such as errors and activity, are translated when shown, by matching them against the catalogue sentence by sentence. One not in the catalogue is shown in English.
- Data from providers, websites and people is shown as written, isolated so it reads correctly inside Arabic text. Product names stay in Latin script and digits stay Western, as UAE business writing usually does.

## Members and sign-in

- Sign-in is email and password. Supabase issues the session token, kept in a secure cookie and checked on every request.
- An admin adds a member with a name, email, password and role. The account is created confirmed and active at once; no email is sent. The admin gives the person their password.
- An admin can set a new password for a member who forgot theirs, unless that person also works in another organisation. Members change their own password with the key button in the header.
- "Forgot password" emails still work where Supabase has SMTP set up.
- Anyone left from an old invitation stays "Invited" until an admin sets their password, which makes them active.

## Research in Arabic and public sources

- Advice is written in Arabic, as a senior salesperson's briefing: why now, recent signals, the way in, the offer, objections with replies, risks and questions. Filler and marketing phrases are banned in the prompt, and every statement still needs cited evidence.
- Evidence values are written in Arabic, except names, which stay as the source writes them. Quotes stay exactly as the page has them.
- Research also searches news, directories and social media from the last year with Tavily, because company websites are often out of date. See step 4 of the research flow in [ARCHITECTURE.md](ARCHITECTURE.md).
- Advice written before this change still shows, without the new sections.

## Not yet verified

- The quality of Arabic advice and of public search results with live Claude and Tavily requests.

- Live Apollo and Hunter requests. Both adapters follow the official documentation and are tested only against local stand-ins. Check that the Apollo key may use people search and enrichment.
- How useful Claude's drafts are with real evidence.

- A live Supabase project: real tokens, adding members through its admin API, and the session pooler. Tests use a local stand-in that signs real ES256 tokens.
- A live Tavily search: result quality, and how well the relevance rules fit real UAE results.
- Live Firecrawl and Claude requests. Both adapters follow the official documentation and are tested only against local stand-ins, so the quality and cost of real research are unknown.
- The default research budgets. Adjust them after the first ten or so real companies.

## Known limits

- Research needs a company website. Public sources are reached only through Tavily's search excerpts, not by visiting those sites. LinkedIn is linked, never read.
- A public excerpt is matched to the company by its name or domain. Two companies with the same name can still be confused, so such claims stay at medium confidence.
- A quote proves that a page says something, not that it is true.
- Text inside images and PDF files is not read.
- Changing a company's segment does not rewrite its advice. Research it again.
- Campaign names come from page titles, so some companies show their domain with "name not established" until someone edits them or Phase 2 researches them.
- A crash between Tavily's answer and the database commit repeats that one search. Budgets count both.
- Members belong to one organisation at a time.
- Companies cannot be exported. Sources already record whether their licence allows it.
- Nothing is sent or read from mailboxes. Replies are recorded by hand.
- Contact frequency limits are not enforced, because the rules for business calls are unclear. Each record shows the last contact.
- Calling hours follow UAE time only. Public holidays are not considered.
- Segment names and keywords are data and stay in the language they were entered in.

## Decisions waiting for Nasaq

1. Legal advice on UAE telemarketing and data protection rules before salespeople use Phase 3. The safeguards are built; counsel must confirm the open questions in [COMPLIANCE.md](COMPLIANCE.md).
2. Supabase region and data residency.
3. Tavily, Firecrawl, Anthropic, Apollo and Hunter plans, and the budgets to go with them. Apollo and Hunter start with a cost of 0 per credit: set the real price under Providers and budgets.
4. A native speaker's review of the Arabic keywords and the interface wording.
