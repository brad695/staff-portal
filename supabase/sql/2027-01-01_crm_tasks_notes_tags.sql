-- GREYS CRM app (crm/): tasks, private notes and contact tags. Three new tables, nothing existing is touched.
-- Contacts are matched by lower-case email, the same key the app uses. Approved managers only (is_app_admin).
create table if not exists public.crm_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 200),
  contact_email text, due date, shop text check (shop in ('Memphis','Nashville')),
  done_at timestamptz, created_by text default auth.email(), created_at timestamptz not null default now()
);
create table if not exists public.crm_notes (
  id uuid primary key default gen_random_uuid(),
  contact_email text not null, kind text not null default 'note' check (kind in ('note','call')),
  body text not null, created_by text default auth.email(), created_at timestamptz not null default now()
);
create table if not exists public.crm_tags (
  email text not null check (email = lower(email)), tag text not null check (length(tag) between 1 and 40),
  created_by text default auth.email(), created_at timestamptz not null default now(),
  primary key (email, tag)
);
create index if not exists crm_notes_contact on public.crm_notes (contact_email);
alter table public.crm_tasks enable row level security;
alter table public.crm_notes enable row level security;
alter table public.crm_tags  enable row level security;
revoke all on public.crm_tasks, public.crm_notes, public.crm_tags from anon;
grant select, insert, update, delete on public.crm_tasks, public.crm_notes, public.crm_tags to authenticated;
create policy crm_tasks_admin on public.crm_tasks for all to authenticated using (public.is_app_admin()) with check (public.is_app_admin());
create policy crm_notes_admin on public.crm_notes for all to authenticated using (public.is_app_admin()) with check (public.is_app_admin());
create policy crm_tags_admin  on public.crm_tags  for all to authenticated using (public.is_app_admin()) with check (public.is_app_admin());
