-- 2026-12-18 — Fondue and Raclette "What's included" lists were backwards (Maverick):
--   "fondue should have apples, cornichons, baguettes, charcuterie, and raclette should have
--    roasted vegetables, sausage, potatoes, charcuterie and bread"
-- The pot (Fondue, 1 per party) and burner + sliced raclette (Raclette, 1 per guest) stay.

update public.rb_experience_types set includes = '[
  {"item": "Pot of fondue", "per": "party"},
  {"item": "Apples"},
  {"item": "Cornichons"},
  {"item": "Baguette"},
  {"item": "Charcuterie"}]'::jsonb
 where name = 'Fondue';
update public.rb_experience_types set includes = '[
  {"item": "Raclette burner", "per": "guest"},
  {"item": "Sliced raclette"},
  {"item": "Roasted vegetables"},
  {"item": "Sausage"},
  {"item": "Potatoes"},
  {"item": "Charcuterie"},
  {"item": "Bread"}]'::jsonb
 where name = 'Raclette';

-- Upcoming Fondue / Raclette BEOs nobody has edited (rev 1): rebuild the menu as
-- package row + the new list + any add-on rows (e.g. chocolate fondue) the guest ticked.
update public.catering_leads l
   set beo = jsonb_set(l.beo, '{menu}',
         jsonb_build_array(l.beo->'menu'->0)
         || public.rb_experience_included_rows(t.includes, r.party_size)
         || coalesce((select jsonb_agg(m order by o) from jsonb_array_elements(l.beo->'menu') with ordinality x(m, o)
                       where m->>'notes' like 'Add-on%'), '[]'::jsonb)),
       beo_rev = l.beo_rev + 1,
       beo_updated_at = now()
  from public.rb_reservations r
  join public.rb_experience_types t on t.id = r.experience_type_id
 where l.reservation_id = r.id
   and t.name in ('Fondue', 'Raclette')
   and l.beo_rev = 1
   and jsonb_typeof(l.beo->'menu') = 'array'
   and l.event_date >= (now() at time zone 'America/Chicago')::date
   and l.stage <> 'lost';
