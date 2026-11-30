-- GREYS Studio marketing emails (2026-11-30): pick who gets it + scheduled sends.
-- Additive: a new column, a new view, a counts function, wider segment check, and em_launch_campaign
-- learning the new audience keys (the old segment keys behave exactly as before).
alter table public.em_campaigns add column if not exists scheduled_at timestamptz;

alter table public.em_campaigns drop constraint if exists em_campaigns_segment_chk;
alter table public.em_campaigns add constraint em_campaigns_segment_chk check (segment = any (array[
  'all','customers-12mo','customers-older','wix-standard','wix-legacy',
  'memphis','nashville','cheese-club','class-guests','recent-buyers']));

-- Audiences: subscribed list contacts matched by email to what they did with us. One person can be in several.
-- Franklin counts as Nashville. "Recent" = the last 90 days.
create or replace view public.em_contact_audiences as
with acts as (
  select lower(r.email) email, lower(e.location) loc, 'class' kind, r.created_at at
    from registrations r join events e on e.id = r.event_id where r.email is not null
  union all
  select lower(t.order_email), lower(coalesce(t.location, case when t.form_name ilike '%nash%' then 'nashville'
           when t.form_name ilike '%frank%' then 'franklin' when t.form_name ilike '%memph%' then 'memphis' end)),
         'class', t.date_created::timestamptz
    from ticketspice_tickets t where t.order_email is not null
  union all
  select lower(email), lower(location), 'class', created_at from rb_reservations
   where email is not null and status not in ('cancelled','canceled','expired')
  union all
  select lower(email), lower(location), 'buy', coalesce(paid_at, created_at) from online_orders
   where env = 'production' and status = 'paid' and email is not null
  union all
  select lower(customer_email), lower(loc_slug), 'buy', square_created_at from square_future_orders where customer_email is not null
  union all
  select lower(email), lower(shop), 'club', created_at from club_members where env = 'production' and status = 'active' and email is not null
  union all
  select lower(gift_email), lower(shop), 'club', created_at from club_members where env = 'production' and status = 'active' and gift_email is not null
)
select distinct c.id contact_id, c.email, a.audience
from em_contacts c
join acts x on x.email = lower(c.email)
cross join lateral (values
  (case when x.loc = 'memphis' then 'memphis' end),
  (case when x.loc in ('nashville','franklin') then 'nashville' end),
  (case when x.kind = 'club' then 'cheese-club' end),
  (case when x.kind = 'class' then 'class-guests' end),
  (case when x.at >= now() - interval '90 days' and x.kind in ('buy','class') then 'recent-buyers' end)
) a(audience)
where a.audience is not null;

revoke all on public.em_contact_audiences from anon;
grant select on public.em_contact_audiences to authenticated;

-- how many subscribed (and not suppressed) people are in each list, for the pickers
create or replace function public.em_audience_counts()
returns table(audience text, n bigint) language sql stable security definer set search_path to 'public' as $$
  select 'all'::text, count(*) from em_contacts c
   where c.subscribed and not exists (select 1 from mail_suppressions m where m.email = lower(c.email))
  union all
  select s.segment, count(*) from em_contact_segments s
   where s.subscribed and not exists (select 1 from mail_suppressions m where m.email = lower(s.email)) group by s.segment
  union all
  select a.audience, count(distinct a.contact_id) from em_contact_audiences a join em_contacts c on c.id = a.contact_id
   where c.subscribed and not exists (select 1 from mail_suppressions m where m.email = lower(c.email)) group by a.audience;
$$;
revoke all on function public.em_audience_counts() from anon, public;
grant execute on function public.em_audience_counts() to authenticated;

create or replace function public.em_launch_campaign(p_campaign uuid)
 returns integer language plpgsql security definer set search_path to 'public' as $function$
declare
  v_count   integer;
  v_mode    text;
  v_segment text;
begin
  if auth.role() is not null and auth.role() <> 'service_role'
     and not public.is_app_admin() then
    raise exception 'Admin only' using errcode = '42501';
  end if;

  select mode, segment into v_mode, v_segment from em_campaigns where id = p_campaign;
  if v_segment is null then
    raise exception 'Campaign % not found', p_campaign;
  end if;

  insert into em_sends (campaign_id, contact_id, email, variant)
  select p_campaign, s.id, s.email,
         case when v_mode = 'ab' and ('x' || substr(md5(s.email), 1, 1))::bit(4)::int % 2 = 1 then 'B' else 'A' end
  from em_contact_segments s
  where s.subscribed
    and (v_segment = 'all' or s.segment = v_segment
         or exists (select 1 from em_contact_audiences a where a.contact_id = s.id and a.audience = v_segment))
    and not exists (select 1 from mail_suppressions m where m.email = lower(s.email))
  on conflict (campaign_id, contact_id) do nothing;

  get diagnostics v_count = row_count;
  update em_campaigns set status = 'sending', launched_at = now() where id = p_campaign;
  return v_count;
end $function$;

-- Scheduled sends: every 2 minutes, only when a campaign is due or a scheduled one is mid-send,
-- campaign-scheduler launches it and sends the batches (no browser tab needed).
select cron.unschedule('email-campaign-scheduler') where exists (select 1 from cron.job where jobname = 'email-campaign-scheduler');
select cron.schedule('email-campaign-scheduler', '*/2 * * * *', $$
  select net.http_post(
    url := 'https://vdvtrevhqalmjwhjhjug.supabase.co/functions/v1/campaign-scheduler',
    body := jsonb_build_object('secret', (select value from public.app_secrets where name = 'cc_cron_secret')),
    headers := jsonb_build_object('Content-Type','application/json'),
    timeout_milliseconds := 150000)
  where exists (select 1 from public.em_campaigns
                 where scheduled_at is not null
                   and ((status = 'scheduled' and scheduled_at <= now()) or status = 'sending'))
$$);
