-- Foundation: application role, helper functions, organisations, members, audit.

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pgcrypto with schema extensions;

-- The web server assumes this role for every user request. It is not a role the
-- Supabase Data API can assume, so a browser session can never act as it.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'nasaq_app') then
    create role nasaq_app nologin nobypassrls;
  end if;
  execute format('grant nasaq_app to %I', current_user);
end $$;

grant usage on schema public, extensions to nasaq_app;

-- Close the Data API: nothing in public is reachable with a publishable key.
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('alter default privileges in schema public revoke all on tables from %I', r);
      execute format('alter default privileges in schema public revoke all on sequences from %I', r);
      execute format('alter default privileges in schema public revoke all on functions from %I', r);
    end if;
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to nasaq_app;

create type public.member_role as enum ('admin', 'manager', 'salesperson');
create type public.member_status as enum ('invited', 'active', 'deactivated');

create function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 120),
  excluded_domains text[] not null default '{}',
  snippet_retention_days integer not null default 180 check (snippet_retention_days between 7 and 730),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));

create table public.roles (
  key public.member_role primary key,
  name text not null,
  description text not null,
  rank smallint not null unique
);
insert into public.roles (key, name, description, rank) values
  ('admin', 'Admin', 'Manages members, providers, budgets and all data', 3),
  ('manager', 'Manager', 'Manages segments, campaigns, assignments and duplicate reviews', 2),
  ('salesperson', 'Salesperson', 'Runs own campaigns and works assigned companies', 1);

create table public.organisation_members (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null references public.roles (key),
  status public.member_status not null default 'invited',
  invited_by uuid references public.profiles (id) on delete set null,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, user_id)
);
create index organisation_members_user_idx on public.organisation_members (user_id, status);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_org_time_idx on public.audit_logs (organisation_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (organisation_id, entity_type, entity_id);

-- Request context, set by the server with SET LOCAL inside each transaction.
create function private.current_user_id() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create function private.current_org_id() returns uuid
language sql stable set search_path = '' as $$
  select nullif(current_setting('app.org_id', true), '')::uuid
$$;

-- Role of the current user in the current organisation; null unless active.
-- Security definer avoids recursive policies on organisation_members.
create function private.current_member_role() returns public.member_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.organisation_members m
  where m.organisation_id = private.current_org_id()
    and m.user_id = private.current_user_id()
    and m.status = 'active'
$$;

create function private.can_read(org uuid) returns boolean
language sql stable set search_path = '' as $$
  select org = private.current_org_id() and (select private.current_member_role()) is not null
$$;

create function private.is_manager(org uuid) returns boolean
language sql stable set search_path = '' as $$
  select org = private.current_org_id() and (select private.current_member_role()) in ('admin', 'manager')
$$;

create function private.is_admin(org uuid) returns boolean
language sql stable set search_path = '' as $$
  select org = private.current_org_id() and (select private.current_member_role()) = 'admin'
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to nasaq_app;

-- Members of an organisation always include an active admin.
create function public.protect_last_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.status <> 'active') then
    -- Serialise concurrent demotions within the organisation.
    perform 1 from public.organisations where id = old.organisation_id for update;
    if found and not exists (
      select 1 from public.organisation_members
      where organisation_id = old.organisation_id and id <> old.id
        and role = 'admin' and status = 'active'
    ) then
      raise exception 'LAST_ADMIN' using errcode = 'check_violation';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger protect_last_admin before update or delete on public.organisation_members
  for each row execute function public.protect_last_admin();
