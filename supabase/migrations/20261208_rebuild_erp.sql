-- SmallBiz ERP: rebuild of business rules on top of the original schema.
-- Safe to run once on the original database (data is kept).

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Staff profiles: public.users mirrors auth.users
-- ---------------------------------------------------------------------------
alter table public.users
  add constraint users_id_auth_fkey foreign key (id) references auth.users(id) on delete cascade;

alter table public.housekeeping drop constraint housekeeping_assigned_to_fkey,
  add constraint housekeeping_assigned_to_fkey foreign key (assigned_to) references public.users(id) on delete set null;
alter table public.inventory_transactions drop constraint inventory_transactions_created_by_fkey,
  add constraint inventory_transactions_created_by_fkey foreign key (created_by) references public.users(id) on delete set null;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.users (id, email, name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    case when not exists (select 1 from public.users) then 'admin' else 'staff' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Profiles for accounts that already exist (first one becomes admin)
insert into public.users (id, email, name, role)
select u.id, u.email, split_part(u.email, '@', 1),
       case when row_number() over (order by u.created_at) = 1
              and not exists (select 1 from public.users) then 'admin' else 'staff' end
from auth.users u
on conflict (id) do nothing;

create or replace function public.my_role()
returns text language sql stable security definer set search_path = '' as $$
  select role from public.users where id = (select auth.uid())
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select role = 'admin' from public.users where id = (select auth.uid())), false)
$$;

-- ---------------------------------------------------------------------------
-- Hotel settings (single row) used on invoices
-- ---------------------------------------------------------------------------
create table if not exists public.hotel_settings (
  id integer primary key default 1 check (id = 1),
  name text not null default 'Life Hotel ร่องขุ่น',
  address text,
  phone text,
  email text,
  tax_id text,
  vat_rate numeric not null default 7 check (vat_rate >= 0 and vat_rate <= 100),
  invoice_note text,
  updated_at timestamptz default now()
);
insert into public.hotel_settings (id) values (1) on conflict (id) do nothing;
alter table public.hotel_settings enable row level security;

-- ---------------------------------------------------------------------------
-- Bookings: valid dates, no double booking, booking source and guests
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column if not exists guests integer not null default 1 check (guests > 0),
  add column if not exists source text;
alter table public.bookings alter column customer_id set not null;
alter table public.bookings alter column room_id set not null;
alter table public.bookings add constraint bookings_dates_check check (check_out > check_in);
alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (room_id with =, daterange(check_in, check_out, '[)') with &&)
  where (status in ('confirmed', 'checked_in'));

create or replace function public.sync_room_status_from_booking()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return new;
  end if;
  if new.status = 'checked_in' then
    update public.rooms set status = 'occupied' where id = new.room_id;
  elsif new.status = 'checked_out' then
    update public.rooms set status = 'available' where id = new.room_id and status = 'occupied';
    insert into public.housekeeping (room_id, status, notes)
    values (new.room_id, 'dirty', 'เช็คเอาท์แล้ว รอทำความสะอาด');
  elsif new.status = 'cancelled' and tg_op = 'UPDATE' and old.status = 'checked_in' then
    update public.rooms set status = 'available' where id = new.room_id and status = 'occupied';
  end if;
  return new;
end $$;

drop trigger if exists trg_sync_room_status on public.bookings;
create trigger trg_sync_room_status after insert or update of status on public.bookings
  for each row execute function public.sync_room_status_from_booking();

-- ---------------------------------------------------------------------------
-- Inventory: ledger is append-only, records who made the movement
-- ---------------------------------------------------------------------------
alter table public.inventory_transactions alter column created_by set default auth.uid();
alter table public.inventory_transactions add constraint inventory_transactions_quantity_check check (quantity >= 0);

create or replace function public.update_inventory_stock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.type = 'in' then
    update public.inventory_items set current_stock = coalesce(current_stock, 0) + new.quantity where id = new.item_id;
  elsif new.type = 'out' then
    update public.inventory_items set current_stock = coalesce(current_stock, 0) - new.quantity where id = new.item_id;
  elsif new.type = 'adjust' then
    update public.inventory_items set current_stock = new.quantity where id = new.item_id;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists trg_customers_updated on public.customers;
create trigger trg_customers_updated before update on public.customers
  for each row execute function public.set_updated_at();
drop trigger if exists trg_inventory_items_updated on public.inventory_items;
create trigger trg_inventory_items_updated before update on public.inventory_items
  for each row execute function public.set_updated_at();
drop trigger if exists trg_hotel_settings_updated on public.hotel_settings;
create trigger trg_hotel_settings_updated before update on public.hotel_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Invoices: automatic numbers, items deleted with their invoice,
-- payments (sales) linked to invoices
-- ---------------------------------------------------------------------------
create sequence if not exists public.invoice_number_seq;

create or replace function public.set_invoice_number()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.invoice_number is null or btrim(new.invoice_number) = '' then
    new.invoice_number := 'INV-' || to_char(now() at time zone 'Asia/Bangkok', 'YYMM') || '-'
                          || lpad(nextval('public.invoice_number_seq')::text, 4, '0');
  end if;
  return new;
end $$;

drop trigger if exists trg_invoice_number on public.invoices;
create trigger trg_invoice_number before insert on public.invoices
  for each row execute function public.set_invoice_number();

alter table public.invoice_items drop constraint invoice_items_invoice_id_fkey,
  add constraint invoice_items_invoice_id_fkey foreign key (invoice_id) references public.invoices(id) on delete cascade;
alter table public.invoices drop constraint invoices_booking_id_fkey,
  add constraint invoices_booking_id_fkey foreign key (booking_id) references public.bookings(id) on delete set null;
alter table public.sales drop constraint sales_booking_id_fkey,
  add constraint sales_booking_id_fkey foreign key (booking_id) references public.bookings(id) on delete set null;
alter table public.sales add column if not exists invoice_id uuid references public.invoices(id) on delete set null;

-- ---------------------------------------------------------------------------
-- Indexes for foreign keys and date filters
-- ---------------------------------------------------------------------------
create index if not exists bookings_room_id_idx on public.bookings (room_id);
create index if not exists bookings_customer_id_idx on public.bookings (customer_id);
create index if not exists bookings_check_in_idx on public.bookings (check_in);
create index if not exists sales_date_idx on public.sales (date);
create index if not exists sales_booking_id_idx on public.sales (booking_id);
create index if not exists sales_invoice_id_idx on public.sales (invoice_id);
create index if not exists expenses_date_idx on public.expenses (date);
create index if not exists invoices_customer_id_idx on public.invoices (customer_id);
create index if not exists invoices_booking_id_idx on public.invoices (booking_id);
create index if not exists invoice_items_invoice_id_idx on public.invoice_items (invoice_id);
create index if not exists housekeeping_room_id_idx on public.housekeeping (room_id);
create index if not exists housekeeping_assigned_to_idx on public.housekeeping (assigned_to);
create index if not exists inventory_transactions_item_id_idx on public.inventory_transactions (item_id);
create index if not exists inventory_transactions_room_id_idx on public.inventory_transactions (room_id);
create index if not exists inventory_transactions_created_by_idx on public.inventory_transactions (created_by);

-- ---------------------------------------------------------------------------
-- Row level security: signed-in staff work with all operational data;
-- staff roles and hotel settings are changed by admins only.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['bookings','customers','expenses','housekeeping','inventory_items',
                           'invoice_items','invoices','rooms','sales'] loop
    execute format('drop policy if exists "Enable all for authenticated" on public.%I', t);
    execute format('drop policy if exists staff_all on public.%I', t);
    execute format('create policy staff_all on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

drop policy if exists "Enable all for authenticated" on public.inventory_transactions;
drop policy if exists staff_read on public.inventory_transactions;
drop policy if exists staff_insert on public.inventory_transactions;
create policy staff_read on public.inventory_transactions for select to authenticated using (true);
create policy staff_insert on public.inventory_transactions for insert to authenticated with check (true);

drop policy if exists users_read on public.users;
drop policy if exists users_update on public.users;
create policy users_read on public.users for select to authenticated using (true);
create policy users_update on public.users for update to authenticated
  using (public.is_admin() or id = (select auth.uid()))
  with check (public.is_admin() or (id = (select auth.uid()) and role = public.my_role()));

drop policy if exists settings_read on public.hotel_settings;
drop policy if exists settings_update on public.hotel_settings;
create policy settings_read on public.hotel_settings for select to authenticated using (true);
create policy settings_update on public.hotel_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.hotel_settings from anon;
grant select, update on public.hotel_settings to authenticated;
grant usage on sequence public.invoice_number_seq to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Role helpers are only for signed-in users (they reveal nothing beyond the caller's own role)
revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.my_role() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_role() to authenticated;

-- Keep invoice lines in the order they were entered
alter table public.invoice_items add column if not exists position integer not null default 0;

-- ---------------------------------------------------------------------------
-- Role-based access: the housekeeping role sees rooms, housekeeping and stock
-- only; customer, booking and money tables are for the other roles.
-- ---------------------------------------------------------------------------
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select role <> 'housekeeping' from public.users where id = (select auth.uid())), false)
$$;
revoke execute on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['bookings','customers','expenses','invoice_items','invoices','sales'] loop
    execute format('drop policy if exists staff_all on public.%I', t);
    execute format('create policy staff_all on public.%I for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()))', t);
  end loop;
  foreach t in array array['rooms','inventory_items'] loop
    execute format('drop policy if exists staff_all on public.%I', t);
    execute format('drop policy if exists all_read on public.%I', t);
    execute format('drop policy if exists staff_write on public.%I', t);
    execute format('create policy all_read on public.%I for select to authenticated using (true)', t);
    execute format('create policy staff_write on public.%I for all to authenticated using ((select public.is_staff())) with check ((select public.is_staff()))', t);
  end loop;
end $$;

-- stock movements by housekeeping staff must still update the item's stock
alter function public.update_inventory_stock() security definer;
