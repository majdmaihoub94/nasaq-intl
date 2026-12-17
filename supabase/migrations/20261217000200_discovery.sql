-- Segments, campaigns, runs, provider limits and durable jobs.

create type public.language_code as enum ('en', 'ar');
create type public.keyword_kind as enum ('include', 'exclude');
create type public.emirate as enum ('dubai', 'abu_dhabi', 'sharjah', 'ajman', 'ras_al_khaimah', 'fujairah', 'umm_al_quwain');
create type public.discovery_provider as enum ('tavily');
create type public.search_depth as enum ('basic', 'advanced');
create type public.campaign_frequency as enum ('manual', 'daily', 'weekly', 'monthly');
create type public.campaign_status as enum ('active', 'paused', 'archived');
create type public.run_kind as enum ('campaign', 'url_import', 'csv_import');
create type public.run_status as enum ('queued', 'running', 'completed', 'partial', 'failed', 'cancelled');
create type public.run_query_status as enum ('pending', 'done', 'failed', 'skipped');
create type public.result_decision as enum ('pending', 'needs_review', 'accepted', 'rejected', 'error');
create type public.job_status as enum ('queued', 'running', 'retrying', 'succeeded', 'partial', 'cancelled', 'dead_letter');
create type public.usage_status as enum ('reserved', 'settled', 'released');

create table public.customer_segments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 120),
  description text not null default '',
  relevant_services text[] not null default '{}',
  target_job_titles text[] not null default '{}',
  qualification_criteria text[] not null default '{}',
  partnership_opportunities text not null default '',
  outreach_approach text not null default '',
  -- Text with a check rather than emirate[]: drivers do not parse custom enum arrays.
  emirates text[] not null default '{}' check (emirates <@ array['dubai', 'abu_dhabi', 'sharjah', 'ajman', 'ras_al_khaimah', 'fujairah', 'umm_al_quwain']),
  priority_weight smallint not null default 50 check (priority_weight between 0 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id)
);
create unique index customer_segments_name_key on public.customer_segments (organisation_id, lower(name));

create table public.segment_keywords (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  segment_id uuid not null,
  kind public.keyword_kind not null,
  language public.language_code not null,
  keyword text not null check (length(btrim(keyword)) between 2 and 100),
  created_at timestamptz not null default now(),
  foreign key (organisation_id, segment_id) references public.customer_segments (organisation_id, id) on delete cascade
);
create unique index segment_keywords_key on public.segment_keywords (segment_id, kind, language, lower(keyword));

create table public.discovery_campaigns (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 120),
  segment_id uuid not null,
  provider public.discovery_provider not null default 'tavily',
  country char(2) not null default 'AE' check (country = 'AE'),
  emirates text[] not null check (cardinality(emirates) >= 1 and emirates <@ array['dubai', 'abu_dhabi', 'sharjah', 'ajman', 'ras_al_khaimah', 'fujairah', 'umm_al_quwain']),
  city text,
  district text,
  languages text[] not null default '{en}' check (cardinality(languages) >= 1 and languages <@ array['en', 'ar']),
  extra_keywords text[] not null default '{}',
  excluded_keywords text[] not null default '{}',
  max_results integer not null default 50 check (max_results between 1 and 500),
  max_queries integer not null default 10 check (max_queries between 1 and 100),
  research_depth public.search_depth not null default 'basic',
  daily_credit_budget integer not null default 25 check (daily_credit_budget between 1 and 10000),
  frequency public.campaign_frequency not null default 'manual',
  status public.campaign_status not null default 'active',
  assigned_to uuid,
  created_by uuid references public.profiles (id) on delete set null,
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, segment_id) references public.customer_segments (organisation_id, id),
  foreign key (organisation_id, assigned_to) references public.organisation_members (organisation_id, user_id) on delete set null (assigned_to)
);
create index discovery_campaigns_list_idx on public.discovery_campaigns (organisation_id, status, created_at desc);
create index discovery_campaigns_due_idx on public.discovery_campaigns (next_run_at) where status = 'active' and next_run_at is not null;
create index discovery_campaigns_segment_idx on public.discovery_campaigns (organisation_id, segment_id);

create table public.discovery_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  campaign_id uuid,
  segment_id uuid,
  kind public.run_kind not null,
  status public.run_status not null default 'queued',
  provider public.discovery_provider,
  trigger text not null default 'manual' check (trigger in ('manual', 'scheduled')),
  -- Hash of everything that affects the provider requests, used to spot repeats.
  fingerprint text not null,
  -- Settings copied at start, so editing a campaign never changes a run in progress.
  config jsonb not null default '{}',
  source_note text,
  estimated_credits integer not null default 0,
  stop_reason text,
  error_message text,
  requested_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check ((kind = 'campaign') = (campaign_id is not null)),
  foreign key (organisation_id, campaign_id) references public.discovery_campaigns (organisation_id, id) on delete cascade,
  foreign key (organisation_id, segment_id) references public.customer_segments (organisation_id, id) on delete set null (segment_id)
);
create index discovery_runs_campaign_idx on public.discovery_runs (organisation_id, campaign_id, created_at desc);
create index discovery_runs_recent_idx on public.discovery_runs (organisation_id, created_at desc);
create unique index discovery_runs_one_active_key on public.discovery_runs (campaign_id)
  where campaign_id is not null and status in ('queued', 'running');

create table public.discovery_run_queries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  run_id uuid not null,
  position integer not null,
  query text not null,
  language public.language_code not null,
  status public.run_query_status not null default 'pending',
  result_count integer not null default 0,
  credits numeric(10, 2),
  error_code text,
  error_message text,
  completed_at timestamptz,
  unique (run_id, position),
  foreign key (organisation_id, run_id) references public.discovery_runs (organisation_id, id) on delete cascade
);

create table public.provider_configurations (
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  provider public.discovery_provider not null,
  enabled boolean not null default true,
  daily_credit_budget integer not null check (daily_credit_budget >= 0),
  monthly_credit_budget integer not null check (monthly_credit_budget >= 0),
  unit_cost_usd numeric(10, 5) not null check (unit_cost_usd >= 0),
  requests_per_minute integer not null check (requests_per_minute between 1 and 5000),
  -- Set after an authentication or plan failure. Cleared by an admin.
  suspended_at timestamptz,
  suspended_reason text,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organisation_id, provider)
);

create table public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  type text not null,
  status public.job_status not null default 'queued',
  idempotency_key text not null,
  payload jsonb not null default '{}',
  run_id uuid,
  attempts integer not null default 0,
  max_attempts integer not null default 4 check (max_attempts between 1 and 10),
  progress_done integer not null default 0,
  progress_total integer not null default 0,
  error_code text,
  error_message text,
  dispatched_at timestamptz,
  heartbeat_at timestamptz,
  cancel_requested_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organisation_id, run_id) references public.discovery_runs (organisation_id, id) on delete cascade
);
create unique index background_jobs_active_key on public.background_jobs (organisation_id, type, idempotency_key)
  where status in ('queued', 'running', 'retrying');
create index background_jobs_open_idx on public.background_jobs (status, dispatched_at) where status in ('queued', 'running', 'retrying');
create index background_jobs_list_idx on public.background_jobs (organisation_id, created_at desc);
create index background_jobs_run_idx on public.background_jobs (run_id);

create table public.provider_usage (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  provider public.discovery_provider not null,
  operation text not null,
  status public.usage_status not null default 'reserved',
  campaign_id uuid,
  run_id uuid,
  job_id uuid references public.background_jobs (id) on delete set null,
  estimated_credits numeric(10, 2) not null check (estimated_credits >= 0),
  actual_credits numeric(10, 2) check (actual_credits >= 0),
  -- What counts against budgets: the actual figure once known, otherwise the estimate.
  counted_credits numeric(10, 2) generated always as (
    case when status = 'released' then 0 else coalesce(actual_credits, estimated_credits) end
  ) stored,
  unit_cost_usd numeric(10, 5) not null,
  http_status integer,
  error_code text,
  provider_request_id text,
  duration_ms integer,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  foreign key (organisation_id, campaign_id) references public.discovery_campaigns (organisation_id, id) on delete set null (campaign_id),
  foreign key (organisation_id, run_id) references public.discovery_runs (organisation_id, id) on delete set null (run_id)
);
create index provider_usage_budget_idx on public.provider_usage (organisation_id, provider, created_at);
create index provider_usage_campaign_idx on public.provider_usage (campaign_id, created_at) where campaign_id is not null;
create index provider_usage_run_idx on public.provider_usage (run_id) where run_id is not null;
