-- Structure for later phases. Phase 1 writes only to activities and scoring_rules.

create type public.claim_state as enum ('confirmed', 'confirmed_negative', 'unknown');
create type public.project_stage as enum (
  'concept', 'architecture', 'interior_design', 'technical_specification', 'mep_design',
  'procurement', 'construction', 'finishing', 'handover', 'completed', 'unknown'
);
create type public.contact_origin as enum ('verified_professional', 'unverified', 'public_company', 'licensed_provider', 'manual');
create type public.email_status as enum ('verified', 'unverified', 'invalid', 'unknown');
create type public.outreach_channel as enum ('email', 'phone', 'linkedin', 'whatsapp', 'in_person');
create type public.draft_status as enum ('draft', 'approved', 'rejected');
create type public.task_status as enum ('open', 'done', 'cancelled');
create type public.meeting_status as enum ('scheduled', 'completed', 'cancelled', 'no_show');

create table public.scoring_rules (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version integer not null check (version > 0),
  rules jsonb not null,
  is_active boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organisation_id, version),
  unique (organisation_id, id)
);
create unique index scoring_rules_one_active_key on public.scoring_rules (organisation_id) where is_active;

create table public.company_intelligence (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  version integer not null check (version > 0),
  model text not null,
  prompt_version text not null,
  content jsonb not null,
  evidence_coverage numeric(4, 3) not null check (evidence_coverage between 0 and 1),
  created_at timestamptz not null default now(),
  unique (company_id, version),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);

create table public.company_scores (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  scoring_rule_id uuid not null,
  company_fit smallint not null check (company_fit between 0 and 100),
  buying_intent smallint not null check (buying_intent between 0 and 100),
  contact_readiness smallint not null check (contact_readiness between 0 and 100),
  overall_priority numeric(5, 2) not null check (overall_priority between 0 and 100),
  evidence_coverage numeric(4, 3) not null check (evidence_coverage between 0 and 1),
  breakdown jsonb not null,
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, scoring_rule_id) references public.scoring_rules (organisation_id, id)
);
create unique index company_scores_current_key on public.company_scores (company_id) where is_current;
create index company_scores_rank_idx on public.company_scores (organisation_id, overall_priority desc) where is_current;

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  full_name text,
  job_title text,
  role_state public.claim_state not null default 'unknown',
  email text,
  email_status public.email_status not null default 'unknown',
  email_verified_at timestamptz,
  phone text,
  linkedin_url text,
  origin public.contact_origin not null,
  preferred_channel public.outreach_channel,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check (email_status <> 'verified' or (email is not null and email_verified_at is not null)),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);
create index contacts_company_idx on public.contacts (organisation_id, company_id);
create index contacts_email_idx on public.contacts (organisation_id, lower(email)) where email is not null;

create table public.contact_sources (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  contact_id uuid not null,
  provider text not null,
  source_url text,
  licence_note text,
  retrieved_at timestamptz not null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organisation_id, contact_id) references public.contacts (organisation_id, id) on delete cascade
);
create index contact_sources_contact_idx on public.contact_sources (organisation_id, contact_id);
create index contact_sources_expiry_idx on public.contact_sources (expires_at) where expires_at is not null;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null,
  project_type text,
  stage public.project_stage not null default 'unknown',
  emirate public.emirate,
  location text,
  expected_timing text,
  automation_need public.claim_state not null default 'unknown',
  automation_contractor_appointed public.claim_state not null default 'unknown',
  is_historical boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id)
);
create index projects_stage_idx on public.projects (organisation_id, stage) where not is_historical;

create table public.project_companies (
  organisation_id uuid not null,
  project_id uuid not null,
  company_id uuid not null,
  relationship text not null,
  source_url text,
  created_at timestamptz not null default now(),
  primary key (project_id, company_id, relationship),
  foreign key (organisation_id, project_id) references public.projects (organisation_id, id) on delete cascade,
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);
create index project_companies_company_idx on public.project_companies (organisation_id, company_id);

create table public.project_signals (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  project_id uuid not null,
  signal_type text not null,
  source_url text not null,
  supporting_text text not null,
  published_at timestamptz,
  retrieved_at timestamptz not null,
  confidence public.confidence_level not null,
  created_at timestamptz not null default now(),
  unique (project_id, signal_type, source_url),
  foreign key (organisation_id, project_id) references public.projects (organisation_id, id) on delete cascade
);

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  project_id uuid,
  name text not null,
  stage public.pipeline_stage not null default 'qualified',
  owner_id uuid,
  estimated_value_aed numeric(14, 2) check (estimated_value_aed >= 0),
  expected_gross_profit_aed numeric(14, 2),
  actual_value_aed numeric(14, 2) check (actual_value_aed >= 0),
  next_action text,
  next_action_at timestamptz,
  lost_reason text,
  disqualified_reason text,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  check (stage <> 'lost' or lost_reason is not null),
  check (stage <> 'disqualified' or disqualified_reason is not null),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, project_id) references public.projects (organisation_id, id) on delete set null (project_id),
  foreign key (organisation_id, owner_id) references public.organisation_members (organisation_id, user_id) on delete set null (owner_id)
);
create index opportunities_stage_idx on public.opportunities (organisation_id, stage);
create index opportunities_company_idx on public.opportunities (organisation_id, company_id);

create table public.opportunity_stage_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  opportunity_id uuid not null,
  from_stage public.pipeline_stage,
  to_stage public.pipeline_stage not null,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now(),
  foreign key (organisation_id, opportunity_id) references public.opportunities (organisation_id, id) on delete cascade
);
create index opportunity_stage_history_idx on public.opportunity_stage_history (organisation_id, opportunity_id, changed_at);

create table public.outreach_drafts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  contact_id uuid,
  channel public.outreach_channel not null,
  language public.language_code not null default 'en',
  purpose text not null,
  subject text,
  body text not null,
  status public.draft_status not null default 'draft',
  model text,
  created_by uuid references public.profiles (id) on delete set null,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, contact_id) references public.contacts (organisation_id, id) on delete set null (contact_id)
);
create index outreach_drafts_company_idx on public.outreach_drafts (organisation_id, company_id);

create table public.outreach_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  contact_id uuid,
  draft_id uuid,
  channel public.outreach_channel not null,
  outcome text,
  approved_by uuid references public.profiles (id) on delete set null,
  performed_by uuid references public.profiles (id) on delete set null,
  performed_at timestamptz not null default now(),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, contact_id) references public.contacts (organisation_id, id) on delete set null (contact_id),
  foreign key (organisation_id, draft_id) references public.outreach_drafts (organisation_id, id) on delete set null (draft_id)
);
create index outreach_history_company_idx on public.outreach_history (organisation_id, company_id, performed_at desc);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  opportunity_id uuid,
  actor_id uuid references public.profiles (id) on delete set null,
  type text not null,
  summary text not null,
  details jsonb not null default '{}',
  occurred_at timestamptz not null default now(),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, opportunity_id) references public.opportunities (organisation_id, id) on delete set null (opportunity_id)
);
create index activities_company_idx on public.activities (organisation_id, company_id, occurred_at desc);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  company_id uuid,
  opportunity_id uuid,
  title text not null,
  due_at timestamptz,
  status public.task_status not null default 'open',
  assigned_to uuid,
  created_by uuid references public.profiles (id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, opportunity_id) references public.opportunities (organisation_id, id) on delete cascade,
  foreign key (organisation_id, assigned_to) references public.organisation_members (organisation_id, user_id) on delete set null (assigned_to)
);
create index tasks_due_idx on public.tasks (organisation_id, assigned_to, due_at) where status = 'open';

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  opportunity_id uuid,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location text,
  status public.meeting_status not null default 'scheduled',
  outcome text,
  owner_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade,
  foreign key (organisation_id, opportunity_id) references public.opportunities (organisation_id, id) on delete set null (opportunity_id),
  foreign key (organisation_id, owner_id) references public.organisation_members (organisation_id, user_id) on delete set null (owner_id)
);
create index meetings_time_idx on public.meetings (organisation_id, starts_at) where status = 'scheduled';

create table public.suppression_list (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  -- Null channel means every channel.
  channel public.outreach_channel,
  kind text not null check (kind in ('email', 'phone', 'domain')),
  value text not null,
  reason text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index suppression_list_key on public.suppression_list (organisation_id, kind, lower(value), channel) nulls not distinct;
