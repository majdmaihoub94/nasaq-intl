# External providers

Checked against official documentation on 16 December 2026. Prices and limits change, so recheck before buying a plan.

| Provider | Phase | Key facts | Licensing notes |
|---|---|---|---|
| [Tavily Search](https://docs.tavily.com/documentation/api-reference/endpoint/search) | 1 | Basic search 1 credit, advanced 2. Up to 20 results per request. Actual credits returned with `include_usage`. 1,000 free credits a month, then USD 0.008 each pay-as-you-go. 100 requests/min free, 1,000 paid | Check the terms on keeping result text. We store URL, title and a short snippet, and clear the snippet on a retention schedule |
| [Firecrawl](https://docs.firecrawl.dev/rate-limits) | 2 | 2 concurrent browsers on free, 5 on Hobby | Target sites' robots.txt and terms still apply |
| [Apollo organisation search](https://docs.apollo.io/reference/organization-search) | 3 | 1 credit per page of up to 100. Some accounts get "only available on paid plans". API key needs the endpoint scope | Contract decides whether records may be kept after cancellation or exported. Confirm before building |
| [Hunter](https://hunter.io/api-documentation/v2) | 3 | Credit-based, cost varies by endpoint | Confirm storage and resale terms |
| [Google Places](https://developers.google.com/maps/documentation/places/web-service/policies) | 5 | Content may not be pre-fetched, cached or stored beyond listed exceptions. `place_id` is exempt. Google Maps attribution is required when displaying results | Live lookup only. Never an input to company records |

## Platform notes

- **Railway:** `railway.json` and `railway.toml` are deprecated, unavailable to new services and [stop being read on 2027-01-01](https://docs.railway.com/infrastructure-as-code). This project uses `.railway/railway.ts`.
- **Supabase keys:** `anon` and `service_role` are [deprecated in early 2027](https://supabase.com/docs/guides/api/api-keys). This project uses publishable and secret keys only.
- **BullMQ:** Redis must run with `maxmemory-policy=noeviction` and [persistence enabled](https://docs.bullmq.io/guide/going-to-production).

## Adding a discovery provider

1. Implement `DiscoveryProvider` in `src/server/providers/discovery/<name>.ts`.
2. Register it in `registry.ts`.
3. Add its id to the `discovery_provider` enum with a migration, and add its default budget in `src/domain/providers/defaults.ts`.
4. Map its errors to `ProviderError` kinds so retries and suspension work.

Campaigns, budgets, ingestion and deduplication need no changes.
