-- CHEESE CLUB: tie a prepaid membership to the register sale that paid for it (2026-12-27)
--
-- Club packages (3 / 6 / 12 months) are sold at the Square register; a manager then adds the buyer in
-- Cheese Club → Members → Add a membership. These columns record which sale it was, and the unique index
-- makes it impossible to add the same package twice. An order can hold more than one package, so each is
-- numbered (pos_unit: 1, 2, …). env keeps test rows apart from real ones.
--
--   pos_order_id  Square order id
--   pos_unit      which package on that order
--   pos_sale      what the console shows: item, cents, shop, sold_on, receipt_number, receipt_url (no customer details)
--
-- Adds columns only: existing members keep nulls, and nothing reads these until square-club is updated.
-- Written by the square-club edge function (comp_add); read by managers through club_members_admin_read.

alter table public.club_members
  add column if not exists pos_order_id text,
  add column if not exists pos_unit smallint,
  add column if not exists pos_sale jsonb;

alter table public.club_members drop constraint if exists club_members_pos_pair;
alter table public.club_members add constraint club_members_pos_pair
  check ((pos_order_id is null) = (pos_unit is null));

create unique index if not exists club_members_pos_sale_key
  on public.club_members (env, pos_order_id, pos_unit) where pos_order_id is not null;
