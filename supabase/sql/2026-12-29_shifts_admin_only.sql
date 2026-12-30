-- 2026-12-29 — STEP 2 of 2: only signed-in managers can read the working schedule.
-- Run AFTER schedule.html / index.html that read portal_posted_shifts are live, or those pages go blank.
drop policy if exists "portal_shifts read" on public.portal_shifts;
drop policy if exists "portal_shifts admin read" on public.portal_shifts;
create policy "portal_shifts admin read" on public.portal_shifts for select to authenticated using (public.is_app_admin());
-- Undo: drop policy "portal_shifts admin read" on public.portal_shifts;
--       create policy "portal_shifts read" on public.portal_shifts for select to anon, authenticated using (true);
