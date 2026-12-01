-- Monthly Pro credit grants: 25 LC (25,000 mLC) to every subscriber on the 1st.
-- Bank caps at 300,000 mLC (=300 LC) inside grant_credits itself.
-- NOTE: verify the exact grant_credits signature before deploying:
--   SELECT pg_get_functiondef(oid) FROM pg_proc WHERE proname = 'grant_credits';
-- The assumed signature is: grant_credits(p_user_id uuid, p_amount_mc integer, p_reason text)

create or replace function monthly_pro_grants()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare r record;
begin
  for r in
    select id from users where subscription = true
  loop
    perform grant_credits(r.id, 25000, 'monthly_subscription');
  end loop;
end;
$$;

-- pg_cron: first day of every month at 00:00 UTC (requires the pg_cron
-- extension; on Supabase: create extension if not exists pg_cron;)
select cron.schedule(
  'monthly-pro-grants',
  '0 0 1 * *',
  $$select monthly_pro_grants()$$
);

-- Fallback if pg_cron is unavailable: run on demand as operator —
--   select monthly_pro_grants();
