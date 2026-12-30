-- 2026-12-30 — Staff see only the POSTED schedule (part 2 of 2: run AFTER the pages are live).
-- Until now anyone with the page's public key could read portal_shifts, drafts included. From here only a signed-in
-- manager can; the edge functions use the service role and are not affected.
-- Migration name: portal_shifts_managers_only.
-- UNDO: drop policy "portal_shifts managers read" on public.portal_shifts;
--       create policy "portal_shifts read" on public.portal_shifts for select to anon, authenticated using (true);

drop policy if exists "portal_shifts read" on public.portal_shifts;
drop policy if exists "portal_shifts managers read" on public.portal_shifts;
create policy "portal_shifts managers read" on public.portal_shifts
  for select to authenticated using ((select public.is_app_admin()));
