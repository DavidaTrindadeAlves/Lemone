create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  phone text,
  email text,
  address text,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  category text,
  description text,
  image_url text,
  sale_price numeric(12,2) check (sale_price is null or sale_price >= 0),
  is_active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  category text,
  unit text not null check (unit in ('g', 'kg', 'ml', 'l', 'unidade', 'caixa', 'pacote', 'tablete')),
  package_quantity numeric(14,4) check (package_quantity is null or package_quantity > 0),
  package_unit text check (package_unit is null or package_unit in ('g', 'kg', 'ml', 'l', 'unidade', 'caixa', 'pacote', 'tablete')),
  purchase_price numeric(12,2) check (purchase_price is null or purchase_price >= 0),
  supplier text,
  last_purchase_at date,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((package_quantity is null) = (package_unit is null))
);

create table if not exists public.inventory (
  ingredient_id uuid primary key references public.ingredients(id) on delete cascade,
  on_hand numeric(14,4) check (on_hand is null or on_hand >= 0),
  minimum_quantity numeric(14,4) check (minimum_quantity is null or minimum_quantity >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.recipes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null unique references public.products(id) on delete restrict,
  yield_quantity numeric(14,4) check (yield_quantity is null or yield_quantity > 0),
  yield_unit text,
  version integer not null default 1 check (version > 0),
  archived_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((yield_quantity is null) = (yield_unit is null))
);

create table if not exists public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  quantity numeric(14,4) not null check (quantity > 0),
  unit text not null check (unit in ('g', 'kg', 'ml', 'l', 'unidade', 'caixa', 'pacote', 'tablete')),
  created_at timestamptz not null default now(),
  unique (recipe_id, ingredient_id)
);

create table if not exists public.recipe_versions (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.recipes(id) on delete restrict,
  version integer not null check (version > 0),
  yield_quantity numeric(14,4),
  yield_unit text,
  ingredients jsonb not null,
  created_by text,
  created_at timestamptz not null default now(),
  unique (recipe_id, version),
  check ((yield_quantity is null) = (yield_unit is null))
);

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  direction text not null check (direction in ('in', 'out')),
  movement_type text not null check (movement_type in ('purchase', 'manual', 'waste', 'adjustment', 'reservation', 'release', 'production')),
  quantity numeric(14,4) not null check (quantity > 0 or movement_type = 'adjustment'),
  reason text not null check (length(trim(reason)) > 0),
  source_type text,
  source_id uuid,
  created_by text,
  created_at timestamptz not null default now(),
  check ((source_type is null) = (source_id is null))
);

create table if not exists public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  order_item_id uuid not null references public.order_items(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  recipe_version_id uuid not null references public.recipe_versions(id) on delete restrict,
  quantity numeric(14,4) not null check (quantity > 0),
  status text not null default 'reserved' check (status in ('reserved', 'released', 'consumed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_item_id, ingredient_id)
);

create table if not exists public.order_item_recipe_snapshots (
  order_item_id uuid primary key references public.order_items(id) on delete cascade,
  recipe_version_id uuid not null references public.recipe_versions(id) on delete restrict,
  snapshot jsonb not null,
  captured_at timestamptz not null default now()
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) > 0),
  phone text,
  email text,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references public.suppliers(id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'received', 'cancelled')),
  total_amount numeric(12,2) check (total_amount is null or total_amount >= 0),
  notes text,
  received_at timestamptz,
  created_by text,
  received_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  quantity numeric(14,4) not null check (quantity > 0),
  unit text not null check (unit in ('g', 'kg', 'ml', 'l', 'unidade', 'caixa', 'pacote', 'tablete')),
  unit_cost numeric(12,4) check (unit_cost is null or unit_cost >= 0),
  created_at timestamptz not null default now(),
  unique (purchase_id, ingredient_id)
);

create table if not exists public.expense_entries (
  id uuid primary key default gen_random_uuid(),
  description text not null check (length(trim(description)) > 0),
  amount numeric(12,2) not null check (amount > 0),
  expense_date date not null default current_date,
  category text,
  purchase_id uuid references public.purchases(id) on delete set null,
  notes text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.production_records (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  completed_at timestamptz,
  completed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.orders
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists customer_address text;

alter table public.order_items
  add column if not exists product_id uuid references public.products(id) on delete set null;

create or replace function public.link_order_item_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.product_id is null then
    select products.id into new.product_id
    from public.products
    where lower(trim(products.name)) = lower(trim(new.product_name))
    order by products.is_active desc, products.created_at
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists order_items_link_product on public.order_items;
create trigger order_items_link_product
  before insert or update of product_name on public.order_items
  for each row execute function public.link_order_item_product();

create index if not exists customers_name_idx on public.customers using gin (to_tsvector('simple', name));
create index if not exists products_active_name_idx on public.products (is_active, name);
create unique index if not exists products_name_case_insensitive_idx on public.products (lower(trim(name)));
create unique index if not exists ingredients_name_case_insensitive_idx on public.ingredients (lower(trim(name)));
create index if not exists recipes_product_id_idx on public.recipes (product_id);
create index if not exists recipe_ingredients_recipe_id_idx on public.recipe_ingredients (recipe_id);
create index if not exists recipe_ingredients_ingredient_id_idx on public.recipe_ingredients (ingredient_id);
create index if not exists inventory_movements_ingredient_date_idx on public.inventory_movements (ingredient_id, created_at desc);
create unique index if not exists inventory_movements_source_idx
  on public.inventory_movements (source_type, source_id, ingredient_id, direction)
  where source_id is not null;
create index if not exists stock_reservations_order_status_idx on public.stock_reservations (order_id, status);
create index if not exists purchases_status_date_idx on public.purchases (status, created_at desc);
create index if not exists expense_entries_date_idx on public.expense_entries (expense_date desc);

create or replace function public.apply_inventory_movement(
  p_ingredient_id uuid,
  p_direction text,
  p_movement_type text,
  p_quantity numeric,
  p_reason text,
  p_created_by text,
  p_source_type text default null,
  p_source_id uuid default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_movement_id uuid;
  v_on_hand numeric(14,4);
  v_movement_quantity numeric(14,4);
  v_movement_direction text;
begin
  if p_movement_type not in ('purchase', 'manual', 'waste', 'adjustment', 'reservation', 'release', 'production') then
    raise exception 'Invalid inventory movement type';
  end if;
  if p_direction not in ('in', 'out') then
    raise exception 'Invalid inventory movement direction';
  end if;
  if p_quantity is null
    or p_quantity < 0
    or (p_quantity = 0 and p_movement_type <> 'adjustment') then
    raise exception 'Movement quantity is invalid';
  end if;
  if (p_source_type is null) <> (p_source_id is null) then
    raise exception 'Movement source type and ID must be provided together';
  end if;

  if p_source_id is not null then
    select id into v_movement_id
    from public.inventory_movements
    where source_type = p_source_type
      and source_id = p_source_id
      and ingredient_id = p_ingredient_id
      and direction = p_direction;
    if v_movement_id is not null then
      return v_movement_id;
    end if;
  end if;

  select on_hand into v_on_hand
  from public.inventory
  where ingredient_id = p_ingredient_id
  for update;
  if not found then
    raise exception 'Inventory record not found for ingredient %', p_ingredient_id;
  end if;

  if p_movement_type = 'adjustment' then
    v_movement_quantity := abs(p_quantity - coalesce(v_on_hand, 0));
    v_movement_direction := case when p_quantity >= coalesce(v_on_hand, 0) then 'in' else 'out' end;
    update public.inventory
    set on_hand = p_quantity, updated_at = now()
    where ingredient_id = p_ingredient_id;
  else
    if v_on_hand is null then
      raise exception 'Record an initial stock count before recording movements';
    end if;
    if p_direction = 'out' and v_on_hand < p_quantity then
      raise exception 'Insufficient inventory for ingredient %', p_ingredient_id;
    end if;
    v_movement_quantity := p_quantity;
    v_movement_direction := p_direction;
    update public.inventory
    set on_hand = on_hand + case when p_direction = 'in' then p_quantity else -p_quantity end,
        updated_at = now()
    where ingredient_id = p_ingredient_id;
  end if;

  insert into public.inventory_movements (
    ingredient_id, direction, movement_type, quantity, reason, source_type, source_id, created_by
  ) values (
    p_ingredient_id, v_movement_direction, p_movement_type, v_movement_quantity, p_reason, p_source_type, p_source_id, p_created_by
  ) returning id into v_movement_id;
  return v_movement_id;
end;
$$;

create or replace function public.save_recipe(
  p_recipe_id uuid,
  p_product_id uuid,
  p_yield_quantity numeric,
  p_yield_unit text,
  p_ingredients jsonb,
  p_created_by text
)
returns table (id uuid, version integer)
language plpgsql
set search_path = ''
as $$
declare
  v_recipe_id uuid;
  v_version integer;
begin
  if p_ingredients is null or jsonb_typeof(p_ingredients) is distinct from 'array' then
    raise exception 'Recipe ingredients must be a JSON array';
  end if;
  if (p_yield_quantity is null) <> (p_yield_unit is null) then
    raise exception 'Recipe yield quantity and unit must be provided together';
  end if;
  if p_yield_quantity is not null and p_yield_quantity <= 0 then
    raise exception 'Recipe yield quantity must be greater than zero';
  end if;

  if p_recipe_id is null then
    insert into public.recipes (product_id, yield_quantity, yield_unit, created_by)
    values (p_product_id, p_yield_quantity, p_yield_unit, p_created_by)
    returning public.recipes.id, public.recipes.version into v_recipe_id, v_version;
  else
    select recipes.version into v_version
    from public.recipes
    where recipes.id = p_recipe_id
    for update;
    if not found then
      raise exception 'Recipe not found';
    end if;
    v_version := v_version + 1;
    update public.recipes
    set product_id = p_product_id,
        yield_quantity = p_yield_quantity,
        yield_unit = p_yield_unit,
        version = v_version,
        updated_at = now()
    where recipes.id = p_recipe_id;
    v_recipe_id := p_recipe_id;
  end if;

  delete from public.recipe_ingredients
  where recipe_ingredients.recipe_id = v_recipe_id;

  insert into public.recipe_ingredients (recipe_id, ingredient_id, quantity, unit)
  select v_recipe_id, item.ingredient_id, item.quantity, item.unit
  from pg_catalog.jsonb_to_recordset(p_ingredients) as item(
    ingredient_id uuid,
    quantity numeric,
    unit text
  );

  insert into public.recipe_versions (recipe_id, version, yield_quantity, yield_unit, ingredients, created_by)
  select v_recipe_id, v_version, p_yield_quantity, p_yield_unit,
    coalesce(jsonb_agg(jsonb_build_object(
      'ingredient_id', recipe_ingredients.ingredient_id,
      'ingredient_name', ingredients.name,
      'quantity', recipe_ingredients.quantity,
      'unit', recipe_ingredients.unit
    ) order by ingredients.name), '[]'::jsonb),
    p_created_by
  from public.recipe_ingredients
  join public.ingredients on ingredients.id = recipe_ingredients.ingredient_id
  where recipe_ingredients.recipe_id = v_recipe_id;

  return query select v_recipe_id, v_version;
end;
$$;

create or replace function public.receive_purchase(p_purchase_id uuid, p_received_by text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_purchase public.purchases%rowtype;
  v_item record;
begin
  select * into v_purchase
  from public.purchases
  where id = p_purchase_id
  for update;
  if not found then
    raise exception 'Purchase not found';
  end if;
  if v_purchase.status = 'received' then
    return false;
  end if;
  if v_purchase.status <> 'draft' then
    raise exception 'Only draft purchases can be received';
  end if;
  if not exists (select 1 from public.purchase_items where purchase_id = p_purchase_id) then
    raise exception 'A purchase must contain at least one item';
  end if;

  for v_item in
    select ingredient_id, quantity
    from public.purchase_items
    where purchase_id = p_purchase_id
  loop
    perform public.apply_inventory_movement(
      v_item.ingredient_id,
      'in',
      'purchase',
      v_item.quantity,
      'Entrada da compra ' || p_purchase_id::text,
      p_received_by,
      'purchase',
      p_purchase_id
    );
  end loop;

  update public.purchases
  set status = 'received', received_at = now(), received_by = p_received_by, updated_at = now()
  where id = p_purchase_id;
  return true;
end;
$$;

insert into public.products (name, category)
values
  ('Torta de Mousse de Limão', 'Tortas'),
  ('Torta de Mousse de Maracujá', 'Tortas'),
  ('Torta de Brownie', 'Tortas'),
  ('Banoffee', 'Tortas'),
  ('Torta Alemã', 'Tortas'),
  ('Torta de Maracujá', 'Tortas'),
  ('Torta de Limão', 'Tortas'),
  ('Mousse de Maracujá', 'Sobremesas'),
  ('Brownie', 'Sobremesas'),
  ('Bolo', 'Bolos'),
  ('Rabanadas Comuns', 'Rabanadas'),
  ('Rabanadas de Doce de Leite', 'Rabanadas'),
  ('Rabanadas de Nutella', 'Rabanadas'),
  ('Pavê de Morango', 'Sobremesas')
on conflict (name) do nothing;

update public.order_items
set product_id = products.id
from public.products
where public.order_items.product_id is null
  and lower(trim(public.order_items.product_name)) = lower(trim(public.products.name));

insert into public.ingredients (name, unit, category)
values
  ('Leite condensado', 'caixa', 'Laticínios'),
  ('Creme de leite', 'caixa', 'Laticínios'),
  ('Suco Tang de limão', 'unidade', 'Outros'),
  ('Suco Tang de maracujá', 'unidade', 'Outros'),
  ('Limão', 'unidade', 'Frutas'),
  ('Maracujá', 'unidade', 'Frutas'),
  ('Chantilly', 'ml', 'Laticínios'),
  ('Biscoito de maisena', 'pacote', 'Mercearia'),
  ('Pote para torta', 'unidade', 'Embalagens'),
  ('Chocolate', 'g', 'Mercearia'),
  ('Chocolate em pó', 'g', 'Mercearia'),
  ('Ovos', 'unidade', 'Laticínios'),
  ('Açúcar', 'g', 'Mercearia'),
  ('Óleo', 'g', 'Mercearia'),
  ('Farinha de trigo', 'g', 'Mercearia'),
  ('Banana', 'unidade', 'Frutas'),
  ('Canela', 'g', 'Mercearia'),
  ('Manteiga', 'tablete', 'Laticínios')
on conflict (name) do nothing;

insert into public.inventory (ingredient_id)
select id from public.ingredients
on conflict (ingredient_id) do nothing;

insert into public.recipes (product_id, yield_quantity, yield_unit)
select id, null, null
from public.products
where name in (
  'Torta de Mousse de Limão',
  'Torta de Mousse de Maracujá',
  'Torta de Brownie',
  'Banoffee',
  'Torta Alemã'
)
on conflict (product_id) do nothing;

insert into public.recipe_ingredients (recipe_id, ingredient_id, quantity, unit)
select recipes.id, ingredients.id, seed.quantity, seed.unit
from (values
  ('Torta de Mousse de Limão', 'Leite condensado', 2, 'caixa'),
  ('Torta de Mousse de Limão', 'Creme de leite', 2, 'caixa'),
  ('Torta de Mousse de Limão', 'Suco Tang de limão', 2, 'unidade'),
  ('Torta de Mousse de Limão', 'Limão', 1, 'unidade'),
  ('Torta de Mousse de Limão', 'Chantilly', 100, 'ml'),
  ('Torta de Mousse de Limão', 'Biscoito de maisena', 1, 'pacote'),
  ('Torta de Mousse de Limão', 'Pote para torta', 1, 'unidade'),
  ('Torta de Mousse de Maracujá', 'Leite condensado', 2, 'caixa'),
  ('Torta de Mousse de Maracujá', 'Creme de leite', 3, 'caixa'),
  ('Torta de Mousse de Maracujá', 'Suco Tang de maracujá', 2, 'unidade'),
  ('Torta de Mousse de Maracujá', 'Maracujá', 1, 'unidade'),
  ('Torta de Mousse de Maracujá', 'Chocolate', 100, 'g'),
  ('Torta de Mousse de Maracujá', 'Pote para torta', 1, 'unidade'),
  ('Torta de Brownie', 'Leite condensado', 2, 'caixa'),
  ('Torta de Brownie', 'Creme de leite', 6, 'caixa'),
  ('Torta de Brownie', 'Chocolate', 100, 'g'),
  ('Torta de Brownie', 'Chocolate em pó', 180, 'g'),
  ('Torta de Brownie', 'Ovos', 4, 'unidade'),
  ('Torta de Brownie', 'Açúcar', 350, 'g'),
  ('Torta de Brownie', 'Óleo', 100, 'g'),
  ('Torta de Brownie', 'Farinha de trigo', 160, 'g'),
  ('Torta de Brownie', 'Pote para torta', 1, 'unidade'),
  ('Banoffee', 'Leite condensado', 2, 'unidade'),
  ('Banoffee', 'Creme de leite', 1, 'unidade'),
  ('Banoffee', 'Banana', 3, 'unidade'),
  ('Banoffee', 'Chantilly', 100, 'ml'),
  ('Banoffee', 'Canela', 1, 'g'),
  ('Banoffee', 'Biscoito de maisena', 1, 'pacote'),
  ('Banoffee', 'Pote para torta', 1, 'unidade'),
  ('Torta Alemã', 'Manteiga', 2, 'tablete'),
  ('Torta Alemã', 'Açúcar', 500, 'g'),
  ('Torta Alemã', 'Chocolate', 150, 'g'),
  ('Torta Alemã', 'Creme de leite', 3, 'unidade'),
  ('Torta Alemã', 'Biscoito de maisena', 1, 'pacote'),
  ('Torta Alemã', 'Pote para torta', 1, 'unidade')
) as seed(product_name, ingredient_name, quantity, unit)
join public.products on products.name = seed.product_name
join public.recipes on recipes.product_id = products.id
join public.ingredients on ingredients.name = seed.ingredient_name
on conflict (recipe_id, ingredient_id) do nothing;

insert into public.recipe_versions (recipe_id, version, yield_quantity, yield_unit, ingredients)
select recipes.id, recipes.version, recipes.yield_quantity, recipes.yield_unit,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'ingredient_id', recipe_ingredients.ingredient_id,
      'ingredient_name', ingredients.name,
      'quantity', recipe_ingredients.quantity,
      'unit', recipe_ingredients.unit
    ) order by ingredients.name)
    from public.recipe_ingredients
    join public.ingredients on ingredients.id = recipe_ingredients.ingredient_id
    where recipe_ingredients.recipe_id = recipes.id
  ), '[]'::jsonb)
from public.recipes
on conflict (recipe_id, version) do nothing;
