-- Row Level Security, privileges and updated_at triggers.
-- Policies apply to nasaq_app. The worker connects as the table owner and
-- filters by organisation in code.

do $$
declare t text; r text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public', t);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on public.%I from %I', t, r);
      end if;
    end loop;
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = t and column_name = 'updated_at') then
      execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function public.set_updated_at()', t);
    end if;
  end loop;
end $$;

-- Trigger functions run without EXECUTE. Nobody needs to call them by name.
do $$
declare f regprocedure; r text;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
             and pg_get_userbyid(p.proowner) = current_user loop
    execute format('revoke execute on function %s from public', f);
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke execute on function %s from %I', f, r);
      end if;
    end loop;
  end loop;
end $$;

-- Every member can read the organisation's operational data. Shared visibility
-- of companies is what stops two salespeople approaching the same one.
do $$
declare t text;
begin
  foreach t in array array[
    'organisation_members', 'customer_segments', 'segment_keywords', 'discovery_campaigns',
    'discovery_runs', 'discovery_run_queries', 'discovery_results', 'provider_configurations',
    'provider_usage', 'background_jobs', 'companies', 'company_identifiers', 'company_locations',
    'company_sources', 'company_evidence', 'company_duplicate_candidates', 'company_intelligence',
    'company_scores', 'scoring_rules', 'contacts', 'contact_sources', 'projects', 'project_companies',
    'project_signals', 'opportunities', 'opportunity_stage_history', 'outreach_drafts',
    'outreach_history', 'activities', 'tasks', 'meetings', 'suppression_list'
  ] loop
    execute format('grant select on public.%I to nasaq_app', t);
    execute format('create policy member_read on public.%I for select to nasaq_app
                    using (private.can_read(organisation_id))', t);
  end loop;
end $$;

grant select on public.roles to nasaq_app;
create policy roles_read on public.roles for select to nasaq_app using (true);

-- Organisation and people
grant select, update (name, excluded_domains, snippet_retention_days) on public.organisations to nasaq_app;
create policy org_read on public.organisations for select to nasaq_app using (private.can_read(id));
create policy org_admin_update on public.organisations for update to nasaq_app
  using (private.is_admin(id)) with check (private.is_admin(id));

grant select, update (full_name) on public.profiles to nasaq_app;
create policy profiles_read on public.profiles for select to nasaq_app using (
  exists (select 1 from public.organisation_members m where m.user_id = profiles.id)
);
create policy profiles_update_self on public.profiles for update to nasaq_app
  using (id = private.current_user_id()) with check (id = private.current_user_id());

grant update (role, status) on public.organisation_members to nasaq_app;
create policy members_admin_update on public.organisation_members for update to nasaq_app
  using (private.is_admin(organisation_id)) with check (private.is_admin(organisation_id));

-- Audit: anyone records their own actions, admins read, nobody edits.
grant select, insert on public.audit_logs to nasaq_app;
create policy audit_insert on public.audit_logs for insert to nasaq_app
  with check (private.can_read(organisation_id) and actor_id = private.current_user_id());
create policy audit_admin_read on public.audit_logs for select to nasaq_app using (private.is_admin(organisation_id));

-- Segments
grant insert, update, delete on public.customer_segments, public.segment_keywords to nasaq_app;
create policy manager_write on public.customer_segments for all to nasaq_app
  using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id));
create policy manager_write on public.segment_keywords for all to nasaq_app
  using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id));

-- Provider budgets
grant insert, update on public.provider_configurations to nasaq_app;
create policy admin_write on public.provider_configurations for all to nasaq_app
  using (private.is_admin(organisation_id)) with check (private.is_admin(organisation_id));

-- Campaigns: managers all, salespeople their own
grant insert, update on public.discovery_campaigns to nasaq_app;
create policy campaign_insert on public.discovery_campaigns for insert to nasaq_app with check (
  private.can_read(organisation_id) and created_by = private.current_user_id()
  and (private.is_manager(organisation_id) or assigned_to is null or assigned_to = private.current_user_id())
);
create policy campaign_update on public.discovery_campaigns for update to nasaq_app
  using (private.is_manager(organisation_id)
         or (private.can_read(organisation_id) and private.current_user_id() in (created_by, assigned_to)))
  with check (private.is_manager(organisation_id)
         or (private.can_read(organisation_id) and private.current_user_id() in (created_by, assigned_to)));

-- Runs: started by members, progressed by the worker
grant insert on public.discovery_runs, public.discovery_run_queries to nasaq_app;
create policy run_insert on public.discovery_runs for insert to nasaq_app with check (
  private.can_read(organisation_id) and requested_by = private.current_user_id() and status = 'queued'
  and (campaign_id is null or private.is_manager(organisation_id) or exists (
    select 1 from public.discovery_campaigns c
    where c.id = campaign_id and private.current_user_id() in (c.created_by, c.assigned_to)))
);
create policy run_query_insert on public.discovery_run_queries for insert to nasaq_app with check (
  private.can_read(organisation_id) and status = 'pending' and exists (
    select 1 from public.discovery_runs r
    where r.id = run_id and r.requested_by = private.current_user_id() and r.status = 'queued')
);

-- Results: import rows arrive pending; reviewers decide
grant insert, update (decision, reasons, is_new_company, company_id, decided_by, decided_at) on public.discovery_results to nasaq_app;
create policy result_insert on public.discovery_results for insert to nasaq_app with check (
  private.can_read(organisation_id) and decision = 'pending' and exists (
    select 1 from public.discovery_runs r
    where r.id = run_id and r.requested_by = private.current_user_id()
      and r.kind <> 'campaign' and r.status = 'queued')
);
create policy result_decide on public.discovery_results for update to nasaq_app
  using (private.can_read(organisation_id)) with check (private.can_read(organisation_id));

-- Jobs: members enqueue and request cancellation of their own
grant insert, update (cancel_requested_at, dispatched_at) on public.background_jobs to nasaq_app;
create policy job_insert on public.background_jobs for insert to nasaq_app with check (
  private.can_read(organisation_id) and created_by = private.current_user_id() and status = 'queued'
);
create policy job_update on public.background_jobs for update to nasaq_app
  using (private.is_manager(organisation_id) or (private.can_read(organisation_id) and created_by = private.current_user_id()))
  with check (private.is_manager(organisation_id) or (private.can_read(organisation_id) and created_by = private.current_user_id()));

-- Companies: salespeople may claim unowned companies and work their own, but
-- cannot take one from a colleague or hand theirs to someone else.
grant insert, update, delete on public.companies to nasaq_app;
create policy company_insert on public.companies for insert to nasaq_app with check (
  private.is_manager(organisation_id)
  or (private.can_read(organisation_id) and (owner_id is null or owner_id = private.current_user_id()))
);
create policy company_update on public.companies for update to nasaq_app
  using (private.is_manager(organisation_id)
         or (private.can_read(organisation_id) and (owner_id is null or owner_id = private.current_user_id())))
  with check (private.is_manager(organisation_id)
         or (private.can_read(organisation_id) and (owner_id is null or owner_id = private.current_user_id())));
create policy company_delete on public.companies for delete to nasaq_app using (private.is_admin(organisation_id));

do $$
declare t text;
begin
  -- Provenance can be added by members; only managers move or remove it (merging).
  foreach t in array array['company_identifiers', 'company_locations', 'company_sources', 'company_evidence'] loop
    execute format('grant insert, update, delete on public.%I to nasaq_app', t);
    execute format('create policy member_insert on public.%I for insert to nasaq_app
                    with check (private.can_read(organisation_id))', t);
    execute format('create policy manager_update on public.%I for update to nasaq_app
                    using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id))', t);
    execute format('create policy manager_delete on public.%I for delete to nasaq_app
                    using (private.is_manager(organisation_id))', t);
  end loop;
end $$;

grant insert, update on public.company_duplicate_candidates to nasaq_app;
create policy member_insert on public.company_duplicate_candidates for insert to nasaq_app
  with check (private.can_read(organisation_id) and status = 'pending');
create policy manager_update on public.company_duplicate_candidates for update to nasaq_app
  using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id));

grant insert, update (company_id) on public.activities to nasaq_app;
create policy member_insert on public.activities for insert to nasaq_app
  with check (private.can_read(organisation_id) and actor_id = private.current_user_id());
create policy manager_update on public.activities for update to nasaq_app
  using (private.is_manager(organisation_id)) with check (private.is_manager(organisation_id));

-- Tables for later phases stay read-only to nasaq_app until their phase adds
-- write policies.
