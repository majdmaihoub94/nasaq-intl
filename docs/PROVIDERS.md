# External providers

Checked against official documentation on 16 and 17 December 2026. Prices and limits change, so recheck before buying a plan.

| Provider | Phase | Key facts | Licensing notes |
|---|---|---|---|
| [Tavily Search](https://docs.tavily.com/documentation/api-reference/endpoint/search) | 1 | Basic search 1 credit, advanced 2. Research uses 3 credits a company: one advanced search of the last year and one basic search of social media. Up to 20 results per request. Actual credits returned with `include_usage`. 1,000 free credits a month, then USD 0.008 each pay-as-you-go. 100 requests/min free, 1,000 paid | Check the terms on keeping result text. We store URL, title and a short snippet, and clear the snippet on a retention schedule |
| [Firecrawl](https://docs.firecrawl.dev/rate-limits) | 2 | Map and scrape cost 1 credit each. 1,000 credits a month and 10 requests/min free | Target sites' robots.txt and terms still apply. We check robots.txt ourselves |
| [Claude](https://platform.claude.com/docs/en/about-claude/pricing) | 2 | `claude-opus-5-5`, USD 4 per million input tokens and 20 per million output. Budgets here count US cents. Two requests for each company | Page text and stored evidence, which can include names published on company websites, are sent to Anthropic |
| [Apollo people search](https://docs.apollo.io/reference/people-api-search) and [enrichment](https://docs.apollo.io/reference/people-enrichment) | 3 | Search is free but hides surnames and emails. Each person revealed with `people/match` costs at least 1 credit. Header `x-api-key`. The key needs the endpoints' scope, otherwise 403. The number revealed per search is set under Settings, Research | The contract decides whether records may be kept after cancellation or exported. Stored with a licence note on each source |
| [Hunter domain search](https://hunter.io/api-documentation/v2#domain-search) and [email verifier](https://hunter.io/api-documentation/v2#email-verifier) | 3 | Header `X-API-KEY`. Domain search returns up to 10 addresses on the free plan, each marked found or inferred. The verifier may answer 202 while it works. 403 means too fast, 429 means the plan is used up. Credits used come back in `X-Credits-Used` | Confirm storage and resale terms |
| [Google Places](https://developers.google.com/maps/documentation/places/web-service/policies) | 5 | Content may not be pre-fetched, cached or stored beyond listed exceptions. `place_id` is exempt. Google Maps attribution is required when displaying results | Live lookup only. Never an input to company records |

## Platform notes

- **Railway:** `railway.json` and `railway.toml` are deprecated, unavailable to new services and [stop being read on 2027-01-01](https://docs.railway.com/infrastructure-as-code). This project uses `.railway/railway.ts`.
- **Supabase keys:** `anon` and `service_role` are [deprecated in early 2027](https://supabase.com/docs/guides/api/api-keys). This project uses publishable and secret keys only.
- **BullMQ:** Redis must run with `maxmemory-policy=noeviction` and [persistence enabled](https://docs.bullmq.io/guide/going-to-production).

## Claude

- Structured outputs fix the shape of every answer. Code then checks the content (see decision 10 in [ARCHITECTURE.md](ARCHITECTURE.md)).
- Server-side refusal fallback is on: if the model declines a request, Anthropic may answer with another Claude model. The model that answered is stored with the advice. A refusal that remains ends the research as failed or partial.
- The model and prompts are in `src/server/providers/ai`. Change `PROMPT_VERSION` with any prompt change.

## Contacts

- An address is **verified** only by a dated verifier result of "valid". A database check enforces it. Apollo's own "verified" status and Hunter's inferred addresses arrive as not verified, and a salesperson can then check them with Hunter, at most once in 30 days.
- A search runs Hunter first, then Apollo, and keeps a checkpoint after each provider and each person revealed, so a retry pays for nothing twice. If one provider fails, what the other found is kept and the search ends as partial.
- Apollo and Hunter start with a unit cost of 0, because their price per credit depends on the plan. Set it under Providers and budgets so that costs are counted.

## Adding a discovery provider

1. Implement `DiscoveryProvider` in `src/server/providers/discovery/<name>.ts`.
2. Register it in `registry.ts`.
3. Add its id to the `discovery_provider` enum with a migration, and add its default budget in `src/domain/providers/defaults.ts`.
4. Map its errors to `ProviderError` kinds so retries and suspension work.

Campaigns, budgets, ingestion and deduplication need no changes.
