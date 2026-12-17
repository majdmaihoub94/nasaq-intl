-- Company research: website pages, quoted evidence, intelligence and scores.

create type public.research_trigger as enum ('manual', 'bulk', 'automatic');
create type public.research_page_kind as enum ('home', 'about', 'services', 'portfolio', 'project', 'contact', 'team', 'news', 'careers');
create type public.research_page_status as enum ('pending', 'fetched', 'failed', 'skipped');
-- The parts of the score that evidence can speak to.
create type public.evidence_factor as enum (
  'service_compatibility', 'customer_segment', 'partnership_potential', 'project_portfolio', 'geography',
  'active_project', 'procurement', 'recent_activity', 'confirmed_interest'
);
create type public.evidence_strength as enum ('strong', 'partial', 'against');

alter table public.organisations
  add column research_max_pages smallint not null default 8 check (research_max_pages between 1 and 15),
  -- Per company in 30 days.
  add column research_max_attempts smallint not null default 3 check (research_max_attempts between 1 and 20),
  -- Off by default: research costs money.
  add column research_auto boolean not null default false,
  add column research_auto_min_relevance smallint not null default 75 check (research_auto_min_relevance between 0 and 100);
grant update (research_max_pages, research_max_attempts, research_auto, research_auto_min_relevance) on public.organisations to nasaq_app;

alter table public.companies add column researched_at timestamptz;

create table public.company_research_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  trigger public.research_trigger not null,
  status public.run_status not null default 'queued',
  website_url text not null,
  max_pages smallint not null check (max_pages between 1 and 15),
  stop_reason text,
  error_message text,
  claims_kept integer not null default 0,
  -- Claims whose quotation was not on the page. Shown, because it measures the model.
  claims_rejected integer not null default 0,
  extracted_at timestamptz,
  requested_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);
create unique index company_research_runs_one_active_key on public.company_research_runs (company_id) where status in ('queued', 'running');
create index company_research_runs_list_idx on public.company_research_runs (organisation_id, created_at desc);
create index company_research_runs_company_idx on public.company_research_runs (organisation_id, company_id, created_at desc);

create table public.company_research_pages (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  run_id uuid not null,
  position smallint not null,
  kind public.research_page_kind not null,
  url text not null,
  status public.research_page_status not null default 'pending',
  http_status integer,
  title text,
  -- Third-party text. Cleared when the run completes, or by the retention job.
  content text,
  suspicious boolean not null default false,
  error_message text,
  retrieved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (run_id, position),
  unique (run_id, url),
  foreign key (organisation_id, run_id) references public.company_research_runs (organisation_id, id) on delete cascade,
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);
create index company_research_pages_company_idx on public.company_research_pages (organisation_id, company_id);
create index company_research_pages_retention_idx on public.company_research_pages (organisation_id, created_at) where content is not null;

alter table public.background_jobs
  add column research_run_id uuid,
  add foreign key (organisation_id, research_run_id) references public.company_research_runs (organisation_id, id) on delete cascade,
  add check (run_id is null or research_run_id is null);
create index background_jobs_research_idx on public.background_jobs (research_run_id) where research_run_id is not null;

alter table public.provider_usage
  add column research_run_id uuid,
  add column model text,
  add column input_tokens integer check (input_tokens >= 0),
  add column output_tokens integer check (output_tokens >= 0),
  add foreign key (organisation_id, research_run_id) references public.company_research_runs (organisation_id, id) on delete set null (research_run_id);
create index provider_usage_research_idx on public.provider_usage (research_run_id) where research_run_id is not null;

alter table public.company_evidence
  add column research_run_id uuid,
  add column factor public.evidence_factor,
  add column strength public.evidence_strength,
  add column project_stage public.project_stage,
  -- The date the source gives for the event, to the first of the month or year.
  add column stated_on date,
  -- Set when a later reading of the same page replaced this row.
  add column superseded_at timestamptz,
  add check ((factor is null) = (strength is null)),
  add foreign key (organisation_id, research_run_id) references public.company_research_runs (organisation_id, id) on delete set null (research_run_id);
create index company_evidence_current_idx on public.company_evidence (organisation_id, company_id) where superseded_at is null;

alter table public.company_intelligence
  add column research_run_id uuid,
  add foreign key (organisation_id, research_run_id) references public.company_research_runs (organisation_id, id) on delete set null (research_run_id);

-- Row Level Security for the new tables, in the same shape as 20261217000500.
do $$
declare t text; r text;
begin
  foreach t in array array['company_research_runs', 'company_research_pages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public', t);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on public.%I from %I', t, r);
      end if;
    end loop;
    execute format('grant select on public.%I to nasaq_app', t);
    execute format('create policy member_read on public.%I for select to nasaq_app using (private.can_read(organisation_id))', t);
    -- Merging two companies moves their research.
    execute format('grant update (company_id) on public.%I to nasaq_app', t);
    execute format('create policy manager_update on public.%I for update to nasaq_app
                    using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id))', t);
  end loop;
end $$;

-- Members ask for research. The worker does everything after that.
grant insert on public.company_research_runs to nasaq_app;
create policy research_insert on public.company_research_runs for insert to nasaq_app with check (
  private.can_read(organisation_id) and requested_by = private.current_user_id() and status = 'queued' and trigger <> 'automatic'
);

-- Whoever may edit a company may judge its evidence. Managers already can.
create policy owner_update on public.company_evidence for update to nasaq_app
  using (private.can_read(organisation_id) and exists (
    select 1 from public.companies c where c.id = company_id and (c.owner_id is null or c.owner_id = private.current_user_id())))
  with check (private.can_read(organisation_id) and exists (
    select 1 from public.companies c where c.id = company_id and (c.owner_id is null or c.owner_id = private.current_user_id())));

-- A score is recalculated in the same transaction as the evidence that changed it.
-- Merging moves old scores and advice to the company that is kept.
grant insert, update (is_current, company_id) on public.company_scores to nasaq_app;
create policy member_insert on public.company_scores for insert to nasaq_app with check (private.can_read(organisation_id));
create policy member_update on public.company_scores for update to nasaq_app
  using (private.can_read(organisation_id)) with check (private.can_read(organisation_id));

grant update (company_id, version) on public.company_intelligence to nasaq_app;
create policy manager_update on public.company_intelligence for update to nasaq_app
  using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id));

-- Rules are versioned. A version can be activated or retired, never rewritten.
grant insert, update (is_active) on public.scoring_rules to nasaq_app;
create policy manager_insert on public.scoring_rules for insert to nasaq_app with check (private.is_manager(organisation_id));
create policy manager_update on public.scoring_rules for update to nasaq_app
  using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id));

-- Starting limits for organisations that already exist. New ones get theirs
-- from createOrganisation.
insert into public.provider_configurations (organisation_id, provider, daily_credit_budget, monthly_credit_budget, unit_cost_usd, requests_per_minute)
select o.id, v.provider::public.discovery_provider, v.daily, v.monthly, v.unit, v.rate
from public.organisations o
cross join (values ('firecrawl', 100, 900, 0.005, 10), ('anthropic', 500, 5000, 0.01, 20)) as v (provider, daily, monthly, unit, rate)
on conflict do nothing;
