-- Companies, provenance and deduplication.

create type public.pipeline_stage as enum (
  'discovered', 'research_pending', 'qualified', 'contact_identified', 'ready_for_outreach',
  'contacted', 'responded', 'meeting_scheduled', 'requirements_collected', 'proposal_requested',
  'proposal_submitted', 'negotiation', 'won', 'lost', 'nurture', 'disqualified'
);
create type public.data_origin as enum ('tavily', 'url_import', 'csv_import', 'manual');
create type public.confidence_level as enum ('high', 'medium', 'low');
create type public.verification_status as enum ('verified', 'unverified', 'disputed');
create type public.identifier_kind as enum ('domain', 'phone', 'licensed_provider_id', 'google_place_id');
create type public.duplicate_status as enum ('pending', 'merged', 'not_duplicate');

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  -- False when only a domain is known and the name shown is a stand-in.
  name_established boolean not null default true,
  name_normalised text not null,
  canonical_domain text,
  website_url text,
  phone text,
  email text,
  description text,
  segment_id uuid,
  stage public.pipeline_stage not null default 'discovered',
  stage_reason text,
  owner_id uuid,
  merged_into_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check (merged_into_id is distinct from id),
  check (stage <> 'disqualified' or stage_reason is not null),
  foreign key (organisation_id, segment_id) references public.customer_segments (organisation_id, id) on delete set null (segment_id),
  foreign key (organisation_id, owner_id) references public.organisation_members (organisation_id, user_id) on delete set null (owner_id),
  foreign key (organisation_id, merged_into_id) references public.companies (organisation_id, id) on delete cascade
);
create unique index companies_domain_key on public.companies (organisation_id, canonical_domain)
  where canonical_domain is not null and merged_into_id is null;
create index companies_list_idx on public.companies (organisation_id, created_at desc, id) where merged_into_id is null;
create index companies_owner_idx on public.companies (organisation_id, owner_id) where merged_into_id is null;
create index companies_segment_idx on public.companies (organisation_id, segment_id);
create index companies_merged_idx on public.companies (organisation_id, merged_into_id) where merged_into_id is not null;
create index companies_name_trgm_idx on public.companies using gin (name_normalised extensions.gin_trgm_ops);

create table public.company_identifiers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  kind public.identifier_kind not null,
  -- Issuer for licensed ids, empty otherwise.
  issuer text not null default '',
  value text not null check (length(value) between 1 and 300),
  is_verified boolean not null default false,
  created_at timestamptz not null default now(),
  check ((kind = 'licensed_provider_id') = (issuer <> '')),
  unique (company_id, kind, issuer, value),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);
create unique index company_identifiers_certain_key on public.company_identifiers (organisation_id, kind, issuer, value)
  where kind in ('domain', 'licensed_provider_id');
create index company_identifiers_lookup_idx on public.company_identifiers (organisation_id, kind, value);

create table public.company_locations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  emirate public.emirate,
  city text,
  district text,
  address text,
  created_at timestamptz not null default now(),
  check (coalesce(emirate::text, city, district, address) is not null),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);
create unique index company_locations_key on public.company_locations
  (company_id, emirate, lower(coalesce(city, '')), lower(coalesce(district, '')), lower(coalesce(address, ''))) nulls not distinct;
create index company_locations_emirate_idx on public.company_locations (organisation_id, emirate);

create table public.discovery_results (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  run_id uuid not null,
  query_id uuid references public.discovery_run_queries (id) on delete set null,
  position integer not null,
  title text,
  url text,
  domain text,
  -- Third-party text. Cleared by the retention job.
  snippet text,
  provider_score real,
  relevance_score smallint check (relevance_score between 0 and 100),
  reasons text[] not null default '{}',
  -- Normalised fields from an import row. Unmapped columns are never stored.
  fields jsonb not null default '{}',
  decision public.result_decision not null default 'pending',
  is_new_company boolean,
  company_id uuid,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  retrieved_at timestamptz not null default now(),
  unique (run_id, position),
  foreign key (organisation_id, run_id) references public.discovery_runs (organisation_id, id) on delete cascade,
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete set null (company_id)
);
create unique index discovery_results_domain_key on public.discovery_results (run_id, domain)
  where domain is not null and query_id is not null;
create index discovery_results_decision_idx on public.discovery_results (organisation_id, decision, retrieved_at desc);
create index discovery_results_company_idx on public.discovery_results (organisation_id, company_id) where company_id is not null;
create index discovery_results_retention_idx on public.discovery_results (organisation_id, retrieved_at) where snippet is not null;

create table public.company_sources (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  origin public.data_origin not null,
  run_id uuid,
  source_url text,
  source_note text,
  licence_note text,
  export_allowed boolean not null default false,
  retrieved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, run_id) references public.discovery_runs (organisation_id, id) on delete set null (run_id)
);
create unique index company_sources_key on public.company_sources (company_id, origin, run_id, source_url) nulls not distinct;

create table public.company_evidence (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  source_id uuid,
  field text not null,
  value text not null,
  supporting_text text,
  source_url text,
  origin public.data_origin not null,
  confidence public.confidence_level not null,
  verification public.verification_status not null default 'unverified',
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  retrieved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, source_id) references public.company_sources (organisation_id, id) on delete cascade
);
create index company_evidence_company_idx on public.company_evidence (organisation_id, company_id, field, retrieved_at desc);

create table public.company_duplicate_candidates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  -- Ordered so that a pair can only be stored once.
  company_a_id uuid not null,
  company_b_id uuid not null,
  similarity real not null check (similarity between 0 and 1),
  reasons text[] not null,
  status public.duplicate_status not null default 'pending',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (company_a_id < company_b_id),
  unique (company_a_id, company_b_id),
  foreign key (organisation_id, company_a_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, company_b_id) references public.companies (organisation_id, id) on delete cascade
);
create index company_duplicates_pending_idx on public.company_duplicate_candidates (organisation_id, created_at desc) where status = 'pending';
