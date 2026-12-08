-- SmallBiz ERP — base tables.
-- Fresh project: run this file, then supabase/migrations/20261208_rebuild_erp.sql
-- (both in the Supabase SQL Editor, in that order).

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text,
  role text default 'staff' check (role in ('admin', 'staff', 'accountant', 'housekeeping')),
  created_at timestamptz default now()
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  email text,
  id_card text,
  nationality text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text,
  price_per_night numeric not null,
  capacity integer default 2,
  status text default 'available' check (status in ('available', 'occupied', 'maintenance')),
  description text,
  created_at timestamptz default now()
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id),
  room_id uuid references public.rooms(id),
  check_in date not null,
  check_out date not null,
  nights integer generated always as (check_out - check_in) stored,
  total_amount numeric,
  status text default 'confirmed' check (status in ('confirmed', 'checked_in', 'checked_out', 'cancelled')),
  notes text,
  created_at timestamptz default now()
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id),
  description text not null,
  amount numeric not null,
  payment_method text,
  date date default current_date,
  created_at timestamptz default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  description text not null,
  amount numeric not null,
  category text,
  date date default current_date,
  created_at timestamptz default now()
);

create table if not exists public.housekeeping (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id),
  status text not null default 'dirty' check (status in ('dirty', 'cleaning', 'clean', 'inspected')),
  assigned_to uuid references public.users(id),
  notes text,
  cleaned_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  unit text,
  current_stock numeric default 0,
  min_stock numeric default 0,
  cost_price numeric,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists public.inventory_transactions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id),
  type text not null check (type in ('in', 'out', 'adjust')),
  quantity numeric not null,
  room_id uuid references public.rooms(id),
  notes text,
  created_at timestamptz default now(),
  created_by uuid references public.users(id)
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  booking_id uuid references public.bookings(id),
  customer_id uuid references public.customers(id),
  issue_date date default current_date,
  due_date date,
  subtotal numeric default 0,
  tax_amount numeric default 0,
  total_amount numeric not null,
  status text default 'draft' check (status in ('draft', 'sent', 'paid', 'overdue', 'cancelled')),
  notes text,
  created_at timestamptz default now()
);

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid references public.invoices(id),
  description text not null,
  quantity numeric default 1,
  unit_price numeric not null,
  amount numeric generated always as (quantity * unit_price) stored
);

alter table public.users enable row level security;
alter table public.customers enable row level security;
alter table public.rooms enable row level security;
alter table public.bookings enable row level security;
alter table public.sales enable row level security;
alter table public.expenses enable row level security;
alter table public.housekeeping enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_transactions enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;

-- Stock movements update the item's stock
create or replace function public.update_inventory_stock()
returns trigger language plpgsql set search_path = '' as $$
begin
  return new; -- replaced by the migration
end $$;
create trigger trg_update_inventory_stock after insert on public.inventory_transactions
  for each row execute function public.update_inventory_stock();

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;
create trigger trg_housekeeping_updated before update on public.housekeeping
  for each row execute function public.set_updated_at();
