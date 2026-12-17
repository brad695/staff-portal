-- ORDER TICKET PRINT TIMING (2026-12-17, Maverick: Nashville tickets print when the order is placed, Memphis
-- stays the same, and it's switchable from the portal next to the online-ordering on/off switch).
--
-- site_content 'order_print' = { memphis:{mode,at,by}, nashville:{mode,at,by} }
--   mode 'placed' → scheduled pickup orders from orderonline.greyscheese.com print as soon as they're paid
--   mode 'pickup' → they print 30 minutes before the pickup time (the old behavior; also the default)
-- Kept apart from 'online_ordering' because set_online_ordering replaces a shop's whole entry there.
-- Written only by set_order_print (is_app_admin); read by square-online-order (v21.5+, every ~10 s).
-- Catering orders always print at payment, whatever the mode.

create or replace function public.set_order_print(p_shop text, p_mode text, p_by text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_app_admin() then raise exception 'Manager sign-in required' using errcode = '42501'; end if;
  if p_shop is null or lower(p_shop) not in ('memphis','nashville') then raise exception 'Unknown shop'; end if;
  if p_mode is null or p_mode not in ('placed','pickup') then raise exception 'Pick when tickets print'; end if;
  insert into public.site_content(key, data, updated_at, updated_by)
  values ('order_print',
          jsonb_build_object(lower(p_shop), jsonb_build_object('mode', p_mode, 'at', now(), 'by', left(coalesce(p_by,''),80))),
          now(), left(coalesce(p_by,''),80))
  on conflict (key) do update
    set data = coalesce(public.site_content.data,'{}'::jsonb) || excluded.data,
        updated_at = now(), updated_by = excluded.updated_by
  returning data into v;
  return v;
end $$;
grant execute on function public.set_order_print(text, text, text) to authenticated, service_role;

insert into public.site_content(key, data, updated_at, updated_by)
values ('order_print', jsonb_build_object(
          'memphis',   jsonb_build_object('mode','pickup','at',now(),'by','setup'),
          'nashville', jsonb_build_object('mode','placed','at',now(),'by','setup')),
        now(), 'setup')
on conflict (key) do nothing;
