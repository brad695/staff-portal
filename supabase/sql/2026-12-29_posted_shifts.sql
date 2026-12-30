-- 2026-12-29 — staff only ever see the POSTED schedule. STEP 1 of 2: additive, safe to run before the pages ship.
-- "Publish & notify" (portal-api publish-week) saves a snapshot of the week in portal_publishes. This view turns the
-- newest snapshot of each location + week back into shift rows, with the same columns the staff pages read from
-- portal_shifts. A week that was never published has no rows here.
-- Runs with the owner's rights on purpose (not security_invoker): staff pages are anon, and step 2 closes
-- portal_shifts to them. It exposes nothing beyond what was published.
create or replace view public.portal_posted_shifts as
with latest as (
  select distinct on (location, week_start) location, week_start, snapshot
  from public.portal_publishes
  order by location, week_start, published_at desc, id desc
), rows as (
  select l.location,
         (r->>'id')::bigint                      as snap_id,
         (r->>'employee_id')::bigint             as employee_id,
         (r->>'date')::date                      as date,
         (r->>'start_time')::time                as start_time,
         (r->>'end_time')::time                  as end_time,
         coalesce(r->>'role', '')                as role,
         coalesce(r->>'note', '')                as note,
         coalesce(nullif(r->>'kind', ''), 'shift') as kind
  from latest l cross join lateral jsonb_array_elements(l.snapshot) r
)
select coalesce(rows.snap_id, m.id) as id,   -- snapshots before 2026-12-29 carry no id: match the live shift (null if it changed)
       rows.employee_id, rows.date, rows.start_time, rows.end_time, rows.role, rows.note, rows.location, rows.kind
from rows
left join lateral (
  select s.id from public.portal_shifts s
  where rows.snap_id is null and s.location = rows.location and s.employee_id = rows.employee_id and s.date = rows.date
    and s.start_time = rows.start_time and s.end_time = rows.end_time
  order by s.id limit 1
) m on true;

revoke all on public.portal_posted_shifts from public, anon, authenticated;
grant select on public.portal_posted_shifts to anon, authenticated, service_role;
