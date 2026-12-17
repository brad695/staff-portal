-- Wine ordering: running inventory + flights (2026-12-17)
-- The weekly sheet no longer needs a full count. Each week starts from last
-- week's on hand + what was ordered, minus what Square says was used (glasses,
-- bottles and each wine's share of the flights). Counting is optional.
-- New and additive only.

alter table public.wine_run_lines
  add column if not exists start_qty    numeric,                    -- on hand at the start of the week (carried forward); null = needs a first count
  add column if not exists est_on_hand  numeric,                    -- start_qty - sold_equiv
  add column if not exists flight_equiv numeric not null default 0; -- bottles poured in flights (included in sold_equiv)

alter table public.wine_runs
  add column if not exists flights_sold jsonb not null default '{}'::jsonb,  -- {"white":n,"rose":n,"red":n} from Square
  add column if not exists flight_wines jsonb not null default '{}'::jsonb;  -- {"white":[wine_id..],"rose":[..],"red":[..]} chosen by the manager

alter table public.wine_settings
  add column if not exists flight_oz numeric not null default 6;    -- wine per flight: 3 pours x 2 oz

-- Mav (Dec 17): build the order at 11 AM Central on Tuesdays instead of 6 AM.
-- pg_cron runs in UTC: 17:00 UTC = 11 AM CST (noon during daylight time).
select cron.alter_job((select jobid from cron.job where jobname = 'wine-orders-weekly'), schedule := '0 17 * * 2');
