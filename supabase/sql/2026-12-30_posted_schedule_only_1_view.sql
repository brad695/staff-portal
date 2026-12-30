-- 2026-12-30 — Staff see only the POSTED schedule (part 1 of 2: safe to run any time, changes nothing on screen).
-- portal_shifts is the managers' working copy. "Publish & notify" saves a snapshot of the week in portal_publishes.
-- portal_posted_shifts = the newest snapshot of each shop's week, one row per shift, same columns staff pages read
-- before. schedule.html, the portal home tile, the day-before reminders and shift-swap offers read this view, so
-- edits in the manager console stay private until the week is published (again).
-- Migration name: portal_posted_shifts.

create or replace view public.portal_posted_shifts
with (security_invoker = true) as
select (e->>'id')::bigint                         as id,          -- portal_shifts.id (null only on old snapshots)
       (e->>'employee_id')::bigint                as employee_id,
       (e->>'date')::date                         as date,
       (e->>'start_time')::time                   as start_time,
       (e->>'end_time')::time                     as end_time,
       coalesce(e->>'role', '')                   as role,
       coalesce(e->>'note', '')                   as note,
       coalesce(nullif(e->>'kind', ''), 'shift')  as kind,
       p.location,
       p.week_start,
       p.published_at,
       p.id                                       as publish_id
from (select distinct on (location, week_start) id, location, week_start, snapshot, published_at
        from public.portal_publishes
       order by location, week_start, published_at desc, id desc) p
cross join lateral jsonb_array_elements(p.snapshot) e;

comment on view public.portal_posted_shifts is
  'The schedule staff are allowed to see: the newest published snapshot of each shop''s week. portal_shifts is the managers'' working copy.';

grant select on public.portal_posted_shifts to anon, authenticated, service_role;

-- Snapshots saved before today carry no shift id, and a swap request needs one. Add it where the working copy still
-- has the same shift. Only the "id" key is added; nobody's hours change. Safe to run again.
update public.portal_publishes p
   set snapshot = (
     select coalesce(jsonb_agg(
              case when e ? 'id' then e else e || coalesce((
                select jsonb_build_object('id', s.id) from public.portal_shifts s
                 where s.location = p.location and s.employee_id = (e->>'employee_id')::bigint
                   and s.date = (e->>'date')::date
                   and s.start_time = (e->>'start_time')::time and s.end_time = (e->>'end_time')::time
                 order by s.id limit 1), '{}'::jsonb) end order by n), '[]'::jsonb)
       from jsonb_array_elements(p.snapshot) with ordinality x(e, n))
 where p.week_start >= current_date - 7
   and exists (select 1 from jsonb_array_elements(p.snapshot) e where not e ? 'id');
