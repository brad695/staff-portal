-- Wine order as a spreadsheet (2026-12-28)
-- Square sales are stored per day, so the sheet can show week-by-week columns
-- (Sun-Sat) and any date range without going back to Square.
-- Inventory counts get their own table (one row per count) instead of living on
-- a weekly run, so a count never "disappears" when a new week starts.
--   on hand now = latest count + cases ordered since - bottles used since
-- Orders that go out are still wine_runs (status 'sent') + wine_run_lines.
-- Additive, plus: drop the one-run-per-week unique key and retire the two old
-- Tuesday drafts (their counts are copied into wine_counts first).

create table if not exists public.wine_daily_sales (
  location text not null,
  day      date not null,
  wine_id  bigint not null references public.wine_items(id) on delete cascade,
  glasses  numeric not null default 0,
  bottles  numeric not null default 0,
  primary key (location, day, wine_id)
);

-- one row per synced day: flights by colour, and marks the day as pulled
create table if not exists public.wine_daily_days (
  location  text not null,
  day       date not null,
  flights   jsonb not null default '{}'::jsonb,   -- {white,rose,red}
  orders    integer not null default 0,
  synced_at timestamptz not null default now(),
  primary key (location, day)
);

create table if not exists public.wine_counts (
  id            bigserial primary key,
  location      text not null,
  wine_id       bigint not null references public.wine_items(id) on delete cascade,
  qty           numeric not null,
  counted_at    timestamptz not null default now(),
  counted_by    text not null default '',
  -- sales on the count's own day that came after the count (filled by the day's sync)
  after_glasses numeric not null default 0,
  after_bottles numeric not null default 0,
  after_flights jsonb not null default '{}'::jsonb
);
create index if not exists wine_counts_wine on public.wine_counts (location, wine_id, counted_at desc);

-- which wines went into the flights, from a week (Sunday) onward
create table if not exists public.wine_weeks (
  location     text not null,
  week_start   date not null,
  flight_wines jsonb not null default '{}'::jsonb,
  primary key (location, week_start)
);

do $$ declare t text; begin
  foreach t in array array['wine_daily_sales','wine_daily_days','wine_counts','wine_weeks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- an order can cover any date range now
alter table public.wine_runs drop constraint if exists wine_runs_location_period_start_key;

-- carry Mav's Dec 17 counts over
insert into public.wine_counts (location, wine_id, qty, counted_at, counted_by)
select r.location, l.wine_id, l.on_hand, coalesce(l.counted_at, now()), 'Dec 17 sheet'
from public.wine_run_lines l join public.wine_runs r on r.id = l.run_id
where l.on_hand is not null and r.status <> 'sent'
  and not exists (select 1 from public.wine_counts c where c.wine_id = l.wine_id);

update public.wine_runs set status = 'old' where status = 'draft';

-- Sundays 17:00 UTC = 11am CST / noon CDT: pull last week's sales, text the manager.
select cron.alter_job((select jobid from cron.job where jobname = 'wine-orders-weekly'), schedule := '0 17 * * 0');

-- Sheet-only mapping: a Square item's sales can count as another wine.
-- Corte Fiore is rung up under Square's "MONTEPULCIANO - Abbondanza" button (Dec 28).
-- Undo: update wine_items set sales_into = null where id = 56;
alter table public.wine_items add column if not exists sales_into bigint references public.wine_items(id) on delete set null;
update public.wine_items set sales_into = (select id from public.wine_items where name ilike 'Corte Fiore%' and location = 'memphis' limit 1)
where location = 'memphis' and square_name = 'MONTEPULCIANO - Abbondanza';

-- The rep text is editable in Settings (blank = standard wording in the function).
alter table public.wine_settings add column if not exists sms_template text not null default '';
alter table public.wine_settings add column if not exists sms_line text not null default '';
