# Nasaq Sales Intelligence

Finds UAE companies that could become Nasaq customers or partners, records where every fact came from, and gives the sales team one shared list to work through.

It covers sign-in and roles, segments, search campaigns, URL and CSV import, the company database with duplicate review, website research with quoted evidence, scoring, background jobs and spending limits. See [docs/PROGRESS.md](docs/PROGRESS.md) for status and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works.

## Run it locally

Needs Node.js 22.19 or newer. Docker is not needed.

1. Install packages.
   ```bash
   npm install
   ```
2. Provide Redis. Skip this if `redis-server` is already installed. Otherwise this builds a local copy from source and needs a C compiler.
   ```bash
   npm run dev:redis-build
   ```
3. Start PostgreSQL, Redis and a local stand-in for Supabase Auth. The first run writes `.env.local` and creates three accounts. The terminal says which, and where the password is.
   ```bash
   npm run dev:stack
   ```
4. In a second terminal, start the web app on http://localhost:3000.
   ```bash
   npm run dev
   ```
5. In a third terminal, start the worker.
   ```bash
   npm run dev:worker
   ```

To search, put a real `TAVILY_API_KEY` in `.env.local` and restart both. To research companies, add `FIRECRAWL_API_KEY` and `ANTHROPIC_API_KEY`. To find and check contacts, add `APOLLO_API_KEY` and `HUNTER_API_KEY`. There are no fake results in development. Invitation and reset links are printed by `dev:stack` instead of being emailed. To start again from nothing, stop it and delete `.local/dev-postgres` and `.local/dev-auth.json`.

## Tests

| Command | What it does |
|---|---|
| `npm run check` | Lint, types and unit tests |
| `npm run test:integration` | Services, security policies and the worker on real PostgreSQL and Redis |
| `npm run build && npm run test:e2e` | The production build in a browser |

Browser tests need Chromium (`npx playwright install chromium`), or set `E2E_BROWSER_CHANNEL=chrome` to use an installed Chrome with a clean profile. Tavily, Firecrawl, Claude and Supabase Auth are local stand-ins in all tests.

## Database migrations

SQL files in `supabase/migrations` run in order, once each, inside a transaction. Applied versions are recorded in `supabase_migrations.schema_migrations`, the table the Supabase CLI also uses.

- Apply to the database in `.env.local`: `npm run db:migrate`
- Production applies them before each release (`preDeploy` in `.railway/railway.ts`).
- To change the schema, add a new file named `YYYYMMDDHHMMSS_description.sql`, then run `npm run db:types`. Never edit a migration that has been deployed.
- There are no down migrations. Take a Supabase backup first, and undo a change with a new migration.

## Set up Supabase

1. Create a project. Choose the region with your data residency needs in mind (see [docs/COMPLIANCE.md](docs/COMPLIANCE.md)).
2. **Authentication > Sign In / Providers:** turn off "Allow new users to sign up". People join by invitation.
3. **Authentication > URL Configuration:** set the Site URL to your `APP_URL`, and add `APP_URL/auth/confirm` to the redirect URLs.
4. **SMTP:** add your own mail server under **Authentication > Emails > SMTP Settings**. The free plan locks the templates below until you do. Without it you can still set up the first admin with `--link` (see Deploy), but team invitations and password reset emails do not work.
5. **Authentication > Emails > Templates:** change the link in two templates. The app does not work with the default links.
   - Invite user: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`
   - Reset password: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`
6. **Database:** copy the **session pooler** connection string (port 5432) and download the SSL certificate.
7. **API keys:** copy the publishable key and a secret key.

The app's tables are closed to Supabase's Data API: both browser roles have no privileges on them.

## Deploy to Railway

`.railway/railway.ts` describes the web service, the worker and Redis. It expects this GitHub repository, branch `main`.

1. Push the code, then sign in and link a project.
   ```bash
   railway login
   ```
   ```bash
   railway link
   ```
2. Review, then create the services.
   ```bash
   railway config plan
   ```
   ```bash
   railway config apply
   ```
3. In the Railway dashboard, give `web` a public domain and set these variables, then redeploy. The first deployment fails until they exist.

   | Variable | web | worker |
   |---|---|---|
   | `DATABASE_URL` | yes | yes |
   | `TAVILY_API_KEY`, `FIRECRAWL_API_KEY`, `ANTHROPIC_API_KEY`, `APOLLO_API_KEY`, `HUNTER_API_KEY` | yes | yes |
   | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `APP_URL` | yes | no |

   `railway.ts` uses `DATABASE_SSL=no-verify`: the connection is encrypted, but the server's identity is not checked. Its comment says how to switch to `verify` with Supabase's certificate.

   The web service needs the API keys only to know which features are configured. Without any of them the app works, and the affected feature says what is missing. After adding Apollo or Hunter, set their price per credit under Settings, Providers and budgets: it starts at 0.
4. Create the organisation and invite the first admin. Run this once.
   ```bash
   railway run --service web npm run admin:bootstrap -- --org "Nasaq Solutions" --email you@example.com --link
   ```
   It prints a private one-time link for setting the password. Without `--link` it sends an email instead. If the link expires, run it again for a new one.
5. Check that Redis reports `noeviction` for `CONFIG GET maxmemory-policy`. BullMQ can lose deliveries otherwise.
6. In the app, open **Settings > Providers and budgets** and match the limits to your Tavily, Firecrawl and Anthropic plans before the first run.

`/api/health` on web checks the database. `/health` on the worker checks the database and Redis. Both services log one JSON object per line.

## If something stops

| What you see | What to do |
|---|---|
| "The background worker is not running" | Check the `worker` service. Waiting jobs start when it is back |
| "Tavily is suspended", or Firecrawl or Claude | The key was rejected or the plan is used up. Fix it, then **Resume** in provider settings |
| A run failed | Open it and choose **Try again**. Finished searches are not repeated |
| Research says the website asks not to be read | Its robots.txt refuses. Add what you know with **Add evidence** |
| A run stopped early | A budget was reached. Raise it, or wait for the next day in UAE time |
