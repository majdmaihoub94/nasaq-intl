-- Sales workflow: contacts, contact search, suppression, outreach, tasks and the pipeline.

create type public.lawful_basis as enum ('not_assessed', 'legitimate_interest', 'consent', 'existing_relationship');
-- Where an email address came from. A guess is a pattern applied to a name.
create type public.email_origin as enum ('provider', 'guessed', 'manual', 'website');

alter table public.organisations
  -- Apollo charges for each person whose details are revealed.
  add column contact_max_reveals smallint not null default 3 check (contact_max_reveals between 0 and 10);
grant update (contact_max_reveals) on public.organisations to nasaq_app;

-- A lost deal, like an unsuitable company, needs a reason.
alter table public.companies add constraint companies_lost_reason check (stage <> 'lost' or stage_reason is not null);

alter table public.contacts
  add column lawful_basis public.lawful_basis not null default 'not_assessed',
  add column lawful_basis_note text check (length(lawful_basis_note) <= 300),
  add column lawful_basis_set_by uuid references public.profiles (id) on delete set null,
  add column lawful_basis_set_at timestamptz,
  add column email_origin public.email_origin,
  -- The last answer of an email verifier, and when it was given.
  add column email_check text check (email_check in ('valid', 'invalid', 'accept_all', 'webmail', 'disposable', 'unknown')),
  add column email_checked_at timestamptz,
  add column notes text check (length(notes) <= 1000),
  add constraint contacts_email_origin check ((email is null) = (email_origin is null)),
  -- Verified means a verifier said the mailbox exists. Nothing else can set it.
  add constraint contacts_verified_needs_check check (email_status <> 'verified' or (email_check = 'valid' and email_checked_at is not null)),
  add constraint contacts_identifiable check (coalesce(full_name, email, phone, linkedin_url) is not null),
  add constraint contacts_linkedin check (linkedin_url is null or linkedin_url ~ '^https://([a-z]{2,3}\.)?linkedin\.com/in/[^/?#\s]+/?$');
create unique index contacts_company_email_key on public.contacts (company_id, lower(email)) where email is not null;

alter table public.contact_sources
  -- The provider's own id for the person, used to recognise them again.
  add column provider_ref text,
  -- What the provider said, such as its own view of the email.
  add column details jsonb not null default '{}';
create index contact_sources_ref_idx on public.contact_sources (organisation_id, provider, provider_ref) where provider_ref is not null;

create table public.contact_searches (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  status public.run_status not null default 'queued',
  providers text[] not null check (cardinality(providers) >= 1 and providers <@ array['apollo', 'hunter']),
  max_reveals smallint not null check (max_reveals between 0 and 10),
  -- Checkpoints, so a retry does not pay twice.
  hunter_done boolean not null default false,
  apollo_candidates jsonb,
  revealed text[] not null default '{}',
  found integer not null default 0,
  added integer not null default 0,
  stop_reason text,
  error_message text,
  requested_by uuid references public.profiles (id) on delete set null,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);
create unique index contact_searches_one_active_key on public.contact_searches (company_id) where status in ('queued', 'running');
create index contact_searches_company_idx on public.contact_searches (organisation_id, company_id, created_at desc);

alter table public.outreach_drafts
  -- Set while Claude writes it. The body is empty until then.
  add column writing boolean not null default false,
  add column evidence uuid[] not null default '{}',
  add column prompt_version text,
  add column error_message text,
  add constraint outreach_drafts_approved check (status <> 'approved' or (reviewed_by is not null and reviewed_at is not null and length(btrim(body)) > 0 and not writing)),
  -- An email with a body needs a subject. One Claude could not write stays empty.
  add constraint outreach_drafts_subject check (channel <> 'email' or writing or status = 'rejected' or length(btrim(body)) = 0 or length(btrim(coalesce(subject, ''))) > 0);
create index outreach_drafts_status_idx on public.outreach_drafts (organisation_id, created_by, status);

alter table public.outreach_history
  add column notes text check (length(notes) <= 1000),
  add constraint outreach_history_outcome check (outcome in ('sent', 'no_answer', 'spoke', 'replied', 'meeting_booked', 'not_interested', 'asked_no_contact', 'bounced'));
create index outreach_history_contact_idx on public.outreach_history (organisation_id, contact_id, performed_at desc) where contact_id is not null;

alter table public.tasks
  add column contact_id uuid,
  add column notes text check (length(notes) <= 1000),
  add constraint tasks_title check (length(btrim(title)) between 2 and 200),
  add constraint tasks_completed check ((status = 'done') = (completed_at is not null)),
  add foreign key (organisation_id, contact_id) references public.contacts (organisation_id, id) on delete set null (contact_id);
create index tasks_company_idx on public.tasks (organisation_id, company_id) where status = 'open';

create table public.company_stage_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null,
  company_id uuid not null,
  from_stage public.pipeline_stage,
  to_stage public.pipeline_stage not null,
  reason text,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now(),
  foreign key (organisation_id, company_id) references public.companies (organisation_id, id) on delete cascade
);
create index company_stage_history_idx on public.company_stage_history (organisation_id, company_id, changed_at);

alter table public.background_jobs
  add column contact_search_id uuid,
  add column contact_id uuid,
  add column outreach_draft_id uuid,
  add foreign key (organisation_id, contact_search_id) references public.contact_searches (organisation_id, id) on delete cascade,
  add foreign key (organisation_id, contact_id) references public.contacts (organisation_id, id) on delete cascade,
  add foreign key (organisation_id, outreach_draft_id) references public.outreach_drafts (organisation_id, id) on delete cascade,
  add check (num_nonnulls(run_id, research_run_id, contact_search_id, contact_id, outreach_draft_id) <= 1);
create index background_jobs_contact_search_idx on public.background_jobs (contact_search_id) where contact_search_id is not null;
create index background_jobs_contact_idx on public.background_jobs (contact_id) where contact_id is not null;
create index background_jobs_draft_idx on public.background_jobs (outreach_draft_id) where outreach_draft_id is not null;

alter table public.provider_usage
  add column contact_search_id uuid,
  add column contact_id uuid,
  add column outreach_draft_id uuid,
  add foreign key (organisation_id, contact_search_id) references public.contact_searches (organisation_id, id) on delete set null (contact_search_id),
  add foreign key (organisation_id, contact_id) references public.contacts (organisation_id, id) on delete set null (contact_id),
  add foreign key (organisation_id, outreach_draft_id) references public.outreach_drafts (organisation_id, id) on delete set null (outreach_draft_id);

-- Suppression ------------------------------------------------------------

alter table public.suppression_list
  add constraint suppression_value check (length(value) between 3 and 254 and value = lower(btrim(value)));
create index suppression_list_lookup_idx on public.suppression_list (organisation_id, kind, value);

/**
 * Why a contact, or a company without one, must not be approached on this
 * channel. Null when nothing stops it. A suppressed email, phone or domain
 * applies to the person whatever the channel, unless the entry names one.
 */
create function private.suppression_reason(org uuid, contact uuid, company uuid, ch public.outreach_channel) returns text
language sql stable security definer set search_path = '' as $$
  select s.reason from public.suppression_list s
  join public.companies co on co.organisation_id = org and co.id = company
  left join public.contacts c on c.organisation_id = org and c.id = contact
  where s.organisation_id = org and (s.channel is null or s.channel = ch) and (
    (s.kind = 'email' and s.value = lower(c.email))
    or (s.kind = 'phone' and s.value = lower(c.phone))
    or (s.kind = 'domain' and (s.value = co.canonical_domain or s.value = lower(split_part(c.email, '@', 2))))
  )
  order by s.created_at limit 1
$$;
revoke all on function private.suppression_reason(uuid, uuid, uuid, public.outreach_channel) from public;
grant execute on function private.suppression_reason(uuid, uuid, uuid, public.outreach_channel) to nasaq_app;

-- The last line of defence: a draft for, or a record of contact with, a
-- suppressed person cannot be stored, whichever code path tries.
create function public.refuse_suppressed_outreach() returns trigger
language plpgsql security definer set search_path = '' as $$
declare reason text;
begin
  -- Each table's own field is read only in its branch: PL/pgSQL does not short-circuit.
  if tg_table_name = 'outreach_drafts' then
    if new.status = 'rejected' then return new; end if;
  -- Recording that someone asked not to be contacted, or that an email bounced, is allowed.
  elsif (to_jsonb(new) ->> 'outcome') in ('asked_no_contact', 'bounced') then
    return new;
  end if;
  reason := private.suppression_reason(new.organisation_id, new.contact_id, new.company_id, new.channel);
  if reason is not null then
    raise exception 'SUPPRESSED' using errcode = 'check_violation', detail = reason;
  end if;
  return new;
end $$;
revoke execute on function public.refuse_suppressed_outreach() from public;
create trigger refuse_suppressed before insert or update on public.outreach_drafts
  for each row execute function public.refuse_suppressed_outreach();
create trigger refuse_suppressed before insert on public.outreach_history
  for each row execute function public.refuse_suppressed_outreach();

-- Row Level Security -----------------------------------------------------

-- The company's owner works it. Managers may work any company, knowingly.
create function private.can_work(org uuid, company uuid) returns boolean
language sql stable set search_path = '' as $$
  select private.is_manager(org) or (private.can_read(org) and exists (
    select 1 from public.companies c where c.organisation_id = org and c.id = company and c.owner_id = private.current_user_id()))
$$;
revoke all on function private.can_work(uuid, uuid) from public;
grant execute on function private.can_work(uuid, uuid) to nasaq_app;

do $$
declare t text; r text;
begin
  foreach t in array array['contact_searches', 'company_stage_history'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public', t);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on public.%I from %I', t, r);
      end if;
    end loop;
    execute format('grant select on public.%I to nasaq_app', t);
    execute format('create policy member_read on public.%I for select to nasaq_app using (private.can_read(organisation_id))', t);
  end loop;
  -- Merging two companies moves everything attached to them.
  foreach t in array array['contact_searches', 'company_stage_history', 'outreach_history', 'tasks'] loop
    execute format('grant update (company_id) on public.%I to nasaq_app', t);
    execute format('create policy manager_update on public.%I for update to nasaq_app
                    using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id))', t);
  end loop;
end $$;

grant insert, update, delete on public.contacts to nasaq_app;
create policy work_insert on public.contacts for insert to nasaq_app with check (private.can_work(organisation_id, company_id) and created_by = private.current_user_id());
create policy work_update on public.contacts for update to nasaq_app
  using (private.can_work(organisation_id, company_id)) with check (private.can_work(organisation_id, company_id));
create policy work_delete on public.contacts for delete to nasaq_app using (private.can_work(organisation_id, company_id));
-- Erasing a person's data is an administrator's task and may touch any company.
create policy admin_delete on public.contacts for delete to nasaq_app using (private.is_admin(organisation_id));

grant insert, update (contact_id) on public.contact_sources to nasaq_app;
create policy work_insert on public.contact_sources for insert to nasaq_app with check (
  private.can_read(organisation_id) and exists (select 1 from public.contacts c where c.id = contact_id and private.can_work(c.organisation_id, c.company_id)));
create policy manager_update on public.contact_sources for update to nasaq_app
  using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id));

grant insert on public.contact_searches to nasaq_app;
create policy search_insert on public.contact_searches for insert to nasaq_app with check (
  private.can_work(organisation_id, company_id) and requested_by = private.current_user_id() and status = 'queued');

grant insert, update (company_id, contact_id, channel, language, purpose, subject, body, status, reviewed_by, reviewed_at, evidence, writing, error_message, model, prompt_version) on public.outreach_drafts to nasaq_app;
create policy work_insert on public.outreach_drafts for insert to nasaq_app with check (private.can_work(organisation_id, company_id) and created_by = private.current_user_id());
create policy work_update on public.outreach_drafts for update to nasaq_app
  using (private.can_work(organisation_id, company_id)) with check (private.can_work(organisation_id, company_id));
-- Erasing a person removes the messages written to them.
grant delete on public.outreach_drafts to nasaq_app;
create policy admin_delete on public.outreach_drafts for delete to nasaq_app using (private.is_admin(organisation_id));

grant insert, update (contact_id, notes) on public.outreach_history to nasaq_app;
create policy work_insert on public.outreach_history for insert to nasaq_app with check (private.can_work(organisation_id, company_id) and performed_by = private.current_user_id());
create policy erase_update on public.outreach_history for update to nasaq_app
  using (private.is_admin(organisation_id)) with check (private.is_admin(organisation_id));

grant insert, update (title, due_at, status, assigned_to, completed_at, notes, contact_id) on public.tasks to nasaq_app;
create policy task_insert on public.tasks for insert to nasaq_app with check (
  private.can_read(organisation_id) and created_by = private.current_user_id()
  and (private.is_manager(organisation_id) or assigned_to = private.current_user_id())
  and (company_id is null or private.can_work(organisation_id, company_id)));
create policy task_update on public.tasks for update to nasaq_app
  using (private.is_manager(organisation_id) or (private.can_read(organisation_id) and private.current_user_id() in (assigned_to, created_by)))
  with check (private.is_manager(organisation_id) or (private.can_read(organisation_id) and assigned_to = private.current_user_id()));

grant insert on public.company_stage_history to nasaq_app;
create policy member_insert on public.company_stage_history for insert to nasaq_app with check (private.can_read(organisation_id) and changed_by = private.current_user_id());

-- Anyone may stop contact with someone. Only an administrator may undo it.
grant insert, delete on public.suppression_list to nasaq_app;
create policy member_insert on public.suppression_list for insert to nasaq_app with check (private.can_read(organisation_id) and created_by = private.current_user_id());
create policy admin_delete on public.suppression_list for delete to nasaq_app using (private.is_admin(organisation_id));

-- Starting limits for organisations that already exist. New ones get theirs
-- from createOrganisation. Prices depend on the plan, so they start at zero.
insert into public.provider_configurations (organisation_id, provider, daily_credit_budget, monthly_credit_budget, unit_cost_usd, requests_per_minute)
select o.id, v.provider::public.discovery_provider, v.daily, v.monthly, 0, v.rate
from public.organisations o
cross join (values ('apollo', 20, 100, 10), ('hunter', 20, 50, 60)) as v (provider, daily, monthly, rate)
on conflict do nothing;
