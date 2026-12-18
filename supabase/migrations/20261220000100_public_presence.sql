-- Research also reads what search engines hold about a company beyond its own
-- website: news, directories and social media. PostgreSQL cannot use a new enum
-- value in the transaction that adds it, so nothing here uses them.

alter type public.data_origin add value 'public_web';
alter type public.research_page_kind add value 'web_mention';
alter type public.research_page_kind add value 'social';

-- Set once the public search has been paid for, so a retry does not pay again.
alter table public.company_research_runs add column searched_at timestamptz;
