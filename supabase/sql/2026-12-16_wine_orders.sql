-- Wine ordering (2026-12-16)
-- Weekly par/order sheet for the dine-in wine list, driven by last week's Square sales.
--   Tuesday cron -> wine-orders {action:"weekly"} builds a draft run per location
--   (previous Tue-Mon sales from Square), texts the manager a link to count.
--   Manager counts on wine.html, adjusts, approves -> each distributor rep is
--   texted only their own lines (Twilio, same secrets as portal-api).
-- All reads/writes go through the wine-orders edge function (service role).
-- New and additive only.

create table if not exists public.wine_settings (
  location     text primary key,
  buffer       numeric not null default 1.25,   -- target = ceil(last week's bottles * buffer)
  notify_phone text not null default '',        -- who gets the "count is ready" text
  sign_off     text not null default 'Brad, GREYS',
  updated_at   timestamptz not null default now()
);
insert into public.wine_settings (location) values ('memphis'), ('nashville') on conflict do nothing;

create table if not exists public.wine_reps (
  id         bigserial primary key,
  name       text not null,
  company    text not null default '',
  phone      text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.wine_items (
  id               bigserial primary key,
  location         text not null default 'memphis',
  square_item_id   text not null,
  variant_key      text not null default '',     -- '' = whole item (Glass/Bottle variations); else one variation is its own wine (e.g. Quadrum White)
  square_name      text not null default '',
  name             text not null default '',     -- display name, editable
  kind             text not null default 'other',-- house | bubbles | rose | white | red | other
  rep_id           bigint references public.wine_reps(id) on delete set null,
  pours_per_bottle numeric not null default 5,
  min_par          integer not null default 0,
  case_size        integer not null default 12,
  unit_cost        numeric,
  active           boolean not null default true,
  auto_off         boolean not null default false,  -- manager switched it off: a sale won't switch it back on
  sort             integer not null default 0,
  created_at       timestamptz not null default now(),
  unique (location, square_item_id, variant_key)
);

create table if not exists public.wine_runs (
  id           bigserial primary key,
  location     text not null,
  period_start date not null,
  period_end   date not null,
  status       text not null default 'draft',    -- draft | sent
  created_at   timestamptz not null default now(),
  refreshed_at timestamptz not null default now(),
  approved_at  timestamptz,
  approved_by  text,
  unique (location, period_start)
);

create table if not exists public.wine_run_lines (
  id           bigserial primary key,
  run_id       bigint not null references public.wine_runs(id) on delete cascade,
  wine_id      bigint not null references public.wine_items(id) on delete cascade,
  glasses_sold numeric not null default 0,
  bottles_sold numeric not null default 0,
  sold_equiv   numeric not null default 0,
  target       integer not null default 0,
  on_hand      numeric,
  order_qty    integer,                          -- manager override; null = max(0, target - on_hand)
  rep_id       bigint,                           -- rep at approval time
  final_qty    integer,                          -- what was texted
  unique (run_id, wine_id)
);

create table if not exists public.wine_sms (
  id       bigserial primary key,
  run_id   bigint references public.wine_runs(id) on delete cascade,
  rep_id   bigint,
  to_phone text not null default '',
  body     text not null default '',
  ok       boolean not null default false,
  error    text not null default '',
  sent_at  timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['wine_settings','wine_reps','wine_items','wine_runs','wine_run_lines','wine_sms'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Tuesdays 12:05 UTC = 6:05am CST / 7:05am CDT: build the week's draft and text the manager.
select cron.schedule(
  'wine-orders-weekly',
  '5 12 * * 2',
  $$select net.http_post(url := 'https://vdvtrevhqalmjwhjhjug.supabase.co/functions/v1/wine-orders', body := jsonb_build_object('action','weekly','secret', (select value from app_secrets where name='cc_cron_secret')), headers := jsonb_build_object('Content-Type','application/json'), timeout_milliseconds := 120000)$$
);
