create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  seed_key text unique,
  customer_name text,
  customer_phone text,
  order_date date not null default current_date,
  delivery_date date,
  delivery_time time,
  delivery_period text,
  notes text,
  production_status text not null default 'to_do'
    check (production_status in ('to_do', 'in_progress', 'ready', 'delivered', 'cancelled')),
  payment_status text not null default 'not_informed'
    check (payment_status in ('pending', 'partial', 'paid', 'not_informed')),
  total_amount numeric(12,2) check (total_amount is null or total_amount >= 0),
  needs_confirmation boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_name text not null check (length(trim(product_name)) > 0),
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) check (unit_price is null or unit_price >= 0),
  subtotal numeric(12,2) generated always as (quantity * unit_price) stored,
  item_payment_status text not null default 'not_informed'
    check (item_payment_status in ('pending', 'partial', 'paid', 'not_informed')),
  created_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  payment_date date not null default current_date,
  payment_method text,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.workspace_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists orders_delivery_date_idx on public.orders(delivery_date);
create index if not exists orders_customer_name_idx on public.orders using gin (to_tsvector('simple', coalesce(customer_name, '')));
create index if not exists orders_production_status_idx on public.orders(production_status);
create index if not exists orders_payment_status_idx on public.orders(payment_status);
create index if not exists order_items_order_id_idx on public.order_items(order_id);
create index if not exists payments_order_id_idx on public.payments(order_id);

create or replace function public.is_workspace_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.workspace_members where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_workspace_member() from public;
grant execute on function public.is_workspace_member() to authenticated;

alter table public.profiles enable row level security;
alter table public.workspace_members enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;

drop policy if exists "Members can read workspace profiles" on public.profiles;
create policy "Members can read workspace profiles" on public.profiles
  for select to authenticated using (public.is_workspace_member());
drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "Members can read workspace membership" on public.workspace_members;
create policy "Members can read workspace membership" on public.workspace_members
  for select to authenticated using (public.is_workspace_member());

drop policy if exists "Members can manage shared orders" on public.orders;
drop policy if exists "Members can read shared orders" on public.orders;
drop policy if exists "Members can create shared orders" on public.orders;
drop policy if exists "Members can update shared orders" on public.orders;
drop policy if exists "Members can delete shared orders" on public.orders;
create policy "Members can read shared orders" on public.orders
  for select to authenticated using (public.is_workspace_member());
create policy "Members can create shared orders" on public.orders
  for insert to authenticated with check (public.is_workspace_member() and created_by = (select auth.uid()));
create policy "Members can update shared orders" on public.orders
  for update to authenticated using (public.is_workspace_member()) with check (public.is_workspace_member());
create policy "Members can delete shared orders" on public.orders
  for delete to authenticated using (public.is_workspace_member());

create or replace function public.prevent_order_creator_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_by is distinct from old.created_by then
    raise exception 'The order creator cannot be changed';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_creator_immutable on public.orders;
create trigger orders_creator_immutable
  before update of created_by on public.orders
  for each row execute function public.prevent_order_creator_change();

drop policy if exists "Members can manage order items" on public.order_items;
create policy "Members can manage order items" on public.order_items
  for all to authenticated
  using (public.is_workspace_member())
  with check (public.is_workspace_member() and exists (
    select 1 from public.orders where orders.id = order_items.order_id
  ));

drop policy if exists "Members can manage payments" on public.payments;
create policy "Members can manage payments" on public.payments
  for all to authenticated
  using (public.is_workspace_member())
  with check (public.is_workspace_member() and exists (
    select 1 from public.orders where orders.id = payments.order_id
  ));

grant select, insert, update on public.profiles to authenticated;
grant select on public.workspace_members to authenticated;
grant select, insert, update, delete on public.orders to authenticated;
grant select, insert, update, delete on public.order_items to authenticated;
grant select, insert, update, delete on public.payments to authenticated;

create or replace function public.save_order(
  p_order_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_order_date date,
  p_delivery_date date,
  p_delivery_time time,
  p_delivery_period text,
  p_notes text,
  p_production_status text,
  p_payment_status text,
  p_total_amount numeric,
  p_needs_confirmation boolean,
  p_items jsonb,
  p_payment_amount numeric,
  p_payment_date date,
  p_payment_method text,
  p_payment_note text
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_received numeric(12,2);
begin
  if not public.is_workspace_member() then
    raise exception 'You are not a member of this workspace';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'An order must have at least one product';
  end if;

  if p_order_id is null then
    insert into public.orders (
      customer_name, customer_phone, order_date, delivery_date, delivery_time,
      delivery_period, notes, production_status, payment_status, total_amount,
      needs_confirmation, created_by
    ) values (
      p_customer_name, p_customer_phone, p_order_date, p_delivery_date, p_delivery_time,
      p_delivery_period, p_notes, p_production_status, p_payment_status, p_total_amount,
      p_needs_confirmation, (select auth.uid())
    ) returning id into v_order_id;
  else
    update public.orders set
      customer_name = p_customer_name,
      customer_phone = p_customer_phone,
      order_date = p_order_date,
      delivery_date = p_delivery_date,
      delivery_time = p_delivery_time,
      delivery_period = p_delivery_period,
      notes = p_notes,
      production_status = p_production_status,
      payment_status = p_payment_status,
      total_amount = p_total_amount,
      needs_confirmation = p_needs_confirmation,
      updated_at = now()
    where id = p_order_id
    returning id into v_order_id;
    if v_order_id is null then
      raise exception 'Order not found or access denied';
    end if;
    delete from public.order_items where order_id = v_order_id;
  end if;

  insert into public.order_items (order_id, product_name, quantity, unit_price, item_payment_status)
  select v_order_id, item.product_name, item.quantity, item.unit_price, item.item_payment_status
  from pg_catalog.jsonb_to_recordset(p_items) as item(
    product_name text,
    quantity integer,
    unit_price numeric,
    item_payment_status text
  );

  if p_payment_amount is not null then
    if p_payment_amount <= 0 then
      raise exception 'Payment amount must be greater than zero';
    end if;
    insert into public.payments (order_id, amount, payment_date, payment_method, notes, created_by)
    values (v_order_id, p_payment_amount, p_payment_date, p_payment_method, p_payment_note, (select auth.uid()));
    select coalesce(sum(amount), 0) into v_received
    from public.payments where order_id = v_order_id;
    update public.orders set
      payment_status = case
        when p_total_amount is not null and v_received >= p_total_amount then 'paid'
        else 'partial'
      end,
      updated_at = now()
    where id = v_order_id;
  end if;
  return v_order_id;
end;
$$;
revoke all on function public.save_order(uuid, text, text, date, date, time, text, text, text, text, numeric, boolean, jsonb, numeric, date, text, text) from public;
grant execute on function public.save_order(uuid, text, text, date, date, time, text, text, text, text, numeric, boolean, jsonb, numeric, date, text, text) to authenticated;

alter table public.orders replica identity full;
alter table public.order_items replica identity full;
alter table public.payments replica identity full;
do $$
begin
  alter publication supabase_realtime add table public.orders;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.order_items;
exception when duplicate_object then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.payments;
exception when duplicate_object then null;
end $$;

insert into public.orders
  (seed_key, customer_name, order_date, delivery_date, delivery_time, delivery_period, notes, production_status, payment_status, needs_confirmation)
values
  ('lemone-2026-marcia-1224', 'Marcia', '2026-12-12', '2026-12-24', null, null, null, 'to_do', 'not_informed', false),
  ('lemone-2026-vizinhas-1224', 'Vizinhas', '2026-12-12', '2026-12-24', null, 'Horário do almoço', null, 'not_informed', false),
  ('lemone-2026-vizinhas-1231', 'Vizinhas', '2026-12-12', '2026-12-31', null, 'Horário do almoço', null, 'not_informed', false),
  ('lemone-2026-anonimo-mousse-banoffee-1219', null, '2026-12-12', '2026-12-19', null, null, 'Banoffee já pago; valor não informado. Pagamento da mousse não informado.', 'to_do', 'not_informed', false),
  ('lemone-2026-xampu-1224', 'Xampu', '2026-12-12', '2026-12-24', null, null, null, 'to_do', 'not_informed', false),
  ('lemone-2026-xampu-1231', 'Xampu', '2026-12-12', '2026-12-31', null, null, null, 'to_do', 'not_informed', false),
  ('lemone-2026-sheila-1224', 'Sheila (vizinha/senhoras)', '2026-12-12', '2026-12-24', null, null, null, 'to_do', 'not_informed', false),
  ('lemone-2026-condominio-mateus-1224', 'Condomínio Mateus', '2026-12-12', '2026-12-24', null, 'Tarde', 'Confirmar a data com o cliente.', 'to_do', 'not_informed', true),
  ('lemone-2026-ana-paula-1223', 'Ana Paula', '2026-12-12', '2026-12-23', '20:00', null, null, 'to_do', 'paid', false),
  ('lemone-2026-tia-claudia-1224', 'Tia Claudia', '2026-12-12', '2026-12-24', null, null, null, 'to_do', 'not_informed', false),
  ('lemone-2026-tia-claudia-1231', 'Tia Claudia', '2026-12-12', '2026-12-31', null, null, null, 'to_do', 'not_informed', false),
  ('lemone-2026-camillo-1223', 'Camillo', '2026-12-12', '2026-12-23', null, null, null, 'to_do', 'not_informed', false),
  ('lemone-2026-camillo-1228', 'Camillo', '2026-12-12', '2026-12-28', null, null, null, 'to_do', 'not_informed', false),
  ('lemone-2026-anonimo-bolo-1227', null, '2026-12-12', '2026-12-27', null, null, 'Confirmar nome do cliente e demais detalhes.', 'to_do', 'not_informed', false)
on conflict (seed_key) do nothing;

insert into public.order_items (order_id, product_name, quantity, unit_price, item_payment_status)
select orders.id, seed.product_name, seed.quantity, null, seed.item_payment_status
from (values
  ('lemone-2026-marcia-1224', 'Rabanadas comuns', 5, 'not_informed'),
  ('lemone-2026-marcia-1224', 'Torta de maracujá', 1, 'not_informed'),
  ('lemone-2026-vizinhas-1224', 'Torta de limão', 1, 'not_informed'),
  ('lemone-2026-vizinhas-1231', 'Brownie', 1, 'not_informed'),
  ('lemone-2026-anonimo-mousse-banoffee-1219', 'Mousse de maracujá', 1, 'not_informed'),
  ('lemone-2026-anonimo-mousse-banoffee-1219', 'Banoffee', 1, 'paid'),
  ('lemone-2026-xampu-1224', 'Torta de brownie', 1, 'not_informed'),
  ('lemone-2026-xampu-1231', 'Torta de limão', 1, 'not_informed'),
  ('lemone-2026-sheila-1224', 'Pavê de morango', 1, 'not_informed'),
  ('lemone-2026-sheila-1224', 'Brownie', 1, 'not_informed'),
  ('lemone-2026-condominio-mateus-1224', 'Torta de brownie', 1, 'not_informed'),
  ('lemone-2026-ana-paula-1223', 'Torta alemã', 1, 'paid'),
  ('lemone-2026-ana-paula-1223', 'Rabanadas de doce de leite', 4, 'paid'),
  ('lemone-2026-ana-paula-1223', 'Rabanadas de Nutella', 2, 'paid'),
  ('lemone-2026-tia-claudia-1224', 'Torta banoffee', 1, 'not_informed'),
  ('lemone-2026-tia-claudia-1231', 'Pavê de morango', 1, 'not_informed'),
  ('lemone-2026-camillo-1223', 'Torta alemã', 1, 'not_informed'),
  ('lemone-2026-camillo-1228', 'Torta de brownie', 1, 'not_informed'),
  ('lemone-2026-anonimo-bolo-1227', 'Bolo', 1, 'not_informed')
) as seed(seed_key, product_name, quantity, item_payment_status)
join public.orders on orders.seed_key = seed.seed_key
where not exists (
  select 1 from public.order_items existing
  where existing.order_id = orders.id and existing.product_name = seed.product_name
);
