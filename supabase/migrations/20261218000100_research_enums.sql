-- PostgreSQL cannot use a new enum value in the transaction that adds it, so
-- these have a migration of their own.

alter type public.discovery_provider add value 'firecrawl';
alter type public.discovery_provider add value 'anthropic';
alter type public.data_origin add value 'website';
