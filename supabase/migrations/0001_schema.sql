-- =====================================================================
-- OTÁVIO GESTÃO — 0001: Esquema de tabelas
-- Execute os arquivos 0001 → 0005 em ordem no SQL Editor do Supabase.
-- =====================================================================

create extension if not exists pgcrypto;

-- Data de hoje no fuso de São Paulo
create or replace function public.sp_today()
returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;

-- ---------------------------------------------------------------------
-- Usuários / perfis
-- ---------------------------------------------------------------------
create table public.profiles (
  id                   uuid primary key references auth.users(id) on delete cascade,
  full_name            text not null default '',
  email                text,
  role                 text not null default 'employee' check (role in ('owner','employee')),
  active               boolean not null default false,
  modules              text[] not null default '{}',
  can_view_payroll     boolean not null default false,
  allow_negative_stock boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Cadastros base
-- ---------------------------------------------------------------------
create table public.product_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  description text,
  created_at  timestamptz not null default now()
);
create unique index product_categories_name_uk on public.product_categories (lower(name));

create table public.suppliers (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(trim(name)) > 0),
  trade_name   text,
  document     text,              -- CNPJ / CPF
  phone        text,
  email        text,
  contact_name text,
  address      text,
  notes        text,
  active       boolean not null default true,
  created_by   uuid default auth.uid() references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index suppliers_name_idx on public.suppliers (lower(name));
create unique index suppliers_document_uk on public.suppliers (document) where document is not null and document <> '';

create table public.products (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (length(trim(name)) > 0),
  kind             text not null check (kind in ('ingrediente','embalagem','produto_acabado','mercadoria')),
  category_id      uuid references public.product_categories(id) on delete set null,
  unit             text not null check (unit in ('kg','g','l','ml','un','pct')),
  current_qty      numeric(14,3) not null default 0,
  min_qty          numeric(14,3) not null default 0 check (min_qty >= 0),
  avg_cost         numeric(14,4) not null default 0 check (avg_cost >= 0),
  sale_price       numeric(14,2) check (sale_price is null or sale_price >= 0),
  supplier_id      uuid references public.suppliers(id) on delete set null,
  expiry_date      date,
  storage_location text,
  sku              text,
  ncm              text,              -- usado na emissão fiscal
  active           boolean not null default true,
  created_by       uuid default auth.uid() references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index products_name_uk on public.products (lower(name), kind);
create index products_kind_idx on public.products (kind) where active;
create index products_category_idx on public.products (category_id);
create index products_supplier_idx on public.products (supplier_id);
create index products_expiry_idx on public.products (expiry_date) where expiry_date is not null;

-- ---------------------------------------------------------------------
-- Estoque
-- ---------------------------------------------------------------------
create table public.inventory_counts (
  id         uuid primary key default gen_random_uuid(),
  counted_at timestamptz not null default now(),
  notes      text,
  items      integer not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null
);

create table public.stock_movements (
  id             uuid primary key default gen_random_uuid(),
  product_id     uuid not null references public.products(id),
  movement_type  text not null check (movement_type in (
                   'saldo_inicial','compra','cancelamento_compra','venda','cancelamento_venda','devolucao_venda',
                   'producao_entrada','producao_consumo','desperdicio','estorno_desperdicio',
                   'feira_saida','feira_retorno','entrada_manual','saida_manual',
                   'ajuste_entrada','ajuste_saida','inventario')),
  quantity       numeric(14,3) not null check (quantity <> 0),   -- com sinal: + entrada / - saída
  unit_cost      numeric(14,4) not null default 0,
  balance_after  numeric(14,3) not null,
  reference_type text,
  reference_id   uuid,
  notes          text,
  created_by     uuid default auth.uid() references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index stock_movements_product_idx on public.stock_movements (product_id, created_at desc);
create index stock_movements_ref_idx on public.stock_movements (reference_type, reference_id);
create index stock_movements_created_idx on public.stock_movements (created_at desc);

-- ---------------------------------------------------------------------
-- Financeiro
-- ---------------------------------------------------------------------
create table public.financial_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  type       text not null check (type in ('receita','despesa')),
  -- false = não entra direto no resultado (ex.: compra de insumos vira estoque e entra via CMV)
  in_result  boolean not null default true,
  is_system  boolean not null default false,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index financial_categories_uk on public.financial_categories (lower(name), type);

create table public.financial_transactions (
  id              uuid primary key default gen_random_uuid(),
  type            text not null check (type in ('receita','despesa')),
  category_id     uuid not null references public.financial_categories(id),
  description     text not null check (length(trim(description)) > 0),
  amount          numeric(14,2) not null check (amount > 0),
  competence_date date not null default public.sp_today(),
  due_date        date,
  status          text not null default 'pendente' check (status in ('pendente','pago','cancelado')),
  paid_at         date,
  payment_method  text check (payment_method is null or payment_method in
                    ('dinheiro','pix','cartao_credito','cartao_debito','boleto','transferencia','vale','outro')),
  source_type     text not null default 'manual' check (source_type in
                    ('manual','compra','venda','feira_despesa','folha','devolucao')),
  source_id       uuid,
  counterparty    text,
  supplier_id     uuid references public.suppliers(id) on delete set null,
  is_confidential boolean not null default false,
  attachment_path text,
  notes           text,
  cancelled_at    timestamptz,
  cancel_reason   text,
  created_by      uuid default auth.uid() references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint ft_paid_chk check (status <> 'pago' or paid_at is not null)
);
-- Impede lançamentos financeiros duplicados vindos da integração entre módulos
create unique index financial_transactions_source_uk on public.financial_transactions (source_type, source_id)
  where source_type in ('compra','venda','feira_despesa','folha') and status <> 'cancelado';
create index ft_competence_idx on public.financial_transactions (competence_date);
create index ft_due_idx on public.financial_transactions (due_date) where status = 'pendente';
create index ft_paid_idx on public.financial_transactions (paid_at) where status = 'pago';
create index ft_category_idx on public.financial_transactions (category_id);

-- ---------------------------------------------------------------------
-- Compras
-- ---------------------------------------------------------------------
create table public.purchases (
  id                       uuid primary key default gen_random_uuid(),
  purchase_number          bigint generated always as identity,
  supplier_id              uuid references public.suppliers(id),
  purchase_date            date not null default public.sp_today(),
  invoice_number           text,
  invoice_key              text,
  payment_method           text not null default 'pix' check (payment_method in
                             ('dinheiro','pix','cartao_credito','cartao_debito','boleto','transferencia','vale','outro')),
  due_date                 date,
  is_paid                  boolean not null default false,
  paid_at                  date,
  freight                  numeric(14,2) not null default 0 check (freight >= 0),
  discount                 numeric(14,2) not null default 0 check (discount >= 0),
  items_total              numeric(14,2) not null default 0,
  total                    numeric(14,2) not null default 0,
  status                   text not null default 'rascunho' check (status in ('rascunho','confirmada','cancelada')),
  attachment_path          text,
  notes                    text,
  financial_transaction_id uuid references public.financial_transactions(id),
  confirmed_at             timestamptz,
  confirmed_by             uuid references auth.users(id) on delete set null,
  cancelled_at             timestamptz,
  cancelled_by             uuid references auth.users(id) on delete set null,
  cancel_reason            text,
  created_by               uuid default auth.uid() references auth.users(id) on delete set null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index purchases_date_idx on public.purchases (purchase_date desc);
create index purchases_supplier_idx on public.purchases (supplier_id);
create unique index purchases_invoice_key_uk on public.purchases (invoice_key)
  where invoice_key is not null and invoice_key <> '' and status <> 'cancelada';

create table public.purchase_items (
  id          uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  product_id  uuid not null references public.products(id),
  quantity    numeric(14,3) not null check (quantity > 0),
  unit_cost   numeric(14,4) not null check (unit_cost >= 0),
  total       numeric(14,2) generated always as (round(quantity * unit_cost, 2)) stored,
  notes       text
);
create index purchase_items_purchase_idx on public.purchase_items (purchase_id);
create index purchase_items_product_idx on public.purchase_items (product_id);

-- ---------------------------------------------------------------------
-- Feiras (antes de vendas, pois vendas referenciam feiras)
-- ---------------------------------------------------------------------
create table public.fairs (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) > 0),
  location          text,
  fair_date         date not null,
  start_time        time,
  end_time          time,
  responsible       text,
  expected_expenses numeric(14,2) not null default 0 check (expected_expenses >= 0),
  status            text not null default 'planejada' check (status in ('planejada','em_andamento','encerrada','cancelada')),
  notes             text,
  closing_summary   jsonb,
  closed_at         timestamptz,
  closed_by         uuid references auth.users(id) on delete set null,
  created_by        uuid default auth.uid() references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index fairs_date_idx on public.fairs (fair_date desc);

create table public.fair_products (
  id             uuid primary key default gen_random_uuid(),
  fair_id        uuid not null references public.fairs(id) on delete cascade,
  product_id     uuid not null references public.products(id),
  qty_sent       numeric(14,3) not null default 0 check (qty_sent >= 0),      -- quantidade prevista/enviada
  dispatched_qty numeric(14,3) not null default 0 check (dispatched_qty >= 0), -- já baixada do estoque central
  unit_cost      numeric(14,4) not null default 0,
  sale_price     numeric(14,2) not null default 0 check (sale_price >= 0),
  qty_returned   numeric(14,3) not null default 0 check (qty_returned >= 0),
  qty_lost       numeric(14,3) not null default 0 check (qty_lost >= 0),
  qty_damaged    numeric(14,3) not null default 0 check (qty_damaged >= 0),
  created_at     timestamptz not null default now(),
  unique (fair_id, product_id)
);

-- ---------------------------------------------------------------------
-- Vendas
-- ---------------------------------------------------------------------
create table public.sales (
  id                       uuid primary key default gen_random_uuid(),
  sale_number              bigint generated always as identity,
  sale_date                timestamptz not null default now(),
  origin                   text not null check (origin in ('loja','encomenda','feira','delivery','outro')),
  customer_name            text,
  customer_phone           text,
  delivery_date            date,
  payment_method           text not null check (payment_method in
                             ('dinheiro','pix','cartao_credito','cartao_debito','boleto','transferencia','vale','outro')),
  subtotal                 numeric(14,2) not null default 0,
  discount                 numeric(14,2) not null default 0 check (discount >= 0),
  total                    numeric(14,2) not null default 0 check (total >= 0),
  returned_amount          numeric(14,2) not null default 0 check (returned_amount >= 0),
  is_paid                  boolean not null default true,
  due_date                 date,
  status                   text not null default 'concluida' check (status in ('concluida','cancelada','devolvida_parcial','devolvida')),
  fair_id                  uuid references public.fairs(id),
  stock_from_fair          boolean not null default false,
  financial_transaction_id uuid references public.financial_transactions(id),
  notes                    text,
  cancel_reason            text,
  cancelled_at             timestamptz,
  cancelled_by             uuid references auth.users(id) on delete set null,
  created_by               uuid default auth.uid() references auth.users(id) on delete set null,
  created_at               timestamptz not null default now()
);
create index sales_date_idx on public.sales (sale_date desc);
create index sales_origin_idx on public.sales (origin);
create index sales_fair_idx on public.sales (fair_id);

create table public.sale_items (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references public.sales(id) on delete cascade,
  product_id   uuid not null references public.products(id),
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_price   numeric(14,2) not null check (unit_price >= 0),
  discount     numeric(14,2) not null default 0 check (discount >= 0),
  total        numeric(14,2) not null check (total >= 0),
  unit_cost    numeric(14,4) not null default 0,     -- custo no momento da venda (CMV)
  returned_qty numeric(14,3) not null default 0 check (returned_qty >= 0),
  constraint sale_items_returned_chk check (returned_qty <= quantity)
);
create index sale_items_sale_idx on public.sale_items (sale_id);
create index sale_items_product_idx on public.sale_items (product_id);

create table public.fair_sales (
  id             uuid primary key default gen_random_uuid(),
  fair_id        uuid not null references public.fairs(id),
  sale_id        uuid not null references public.sales(id),
  product_id     uuid not null references public.products(id),
  quantity       numeric(14,3) not null check (quantity > 0),
  unit_price     numeric(14,2) not null check (unit_price >= 0),
  total          numeric(14,2) not null check (total >= 0),
  payment_method text not null,
  sold_at        timestamptz not null default now(),
  cancelled      boolean not null default false,
  created_by     uuid default auth.uid() references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index fair_sales_fair_idx on public.fair_sales (fair_id);

create table public.fair_expenses (
  id                       uuid primary key default gen_random_uuid(),
  fair_id                  uuid not null references public.fairs(id),
  category                 text not null check (category in ('taxa_participacao','alimentacao','estacionamento','materiais','outros')),
  description              text,
  amount                   numeric(14,2) not null check (amount > 0),
  expense_date             date not null default public.sp_today(),
  payment_method           text not null default 'pix',
  is_paid                  boolean not null default true,
  status                   text not null default 'ativa' check (status in ('ativa','cancelada')),
  financial_transaction_id uuid references public.financial_transactions(id),
  created_by               uuid default auth.uid() references auth.users(id) on delete set null,
  created_at               timestamptz not null default now()
);
create index fair_expenses_fair_idx on public.fair_expenses (fair_id);

-- ---------------------------------------------------------------------
-- Fichas técnicas e produção
-- ---------------------------------------------------------------------
create table public.recipes (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(trim(name)) > 0),
  product_id        uuid not null references public.products(id),  -- produto acabado gerado
  yield_qty         numeric(14,3) not null check (yield_qty > 0),   -- rendimento (na unidade do produto)
  prep_time_minutes integer check (prep_time_minutes is null or prep_time_minutes >= 0),
  responsible       text,
  instructions      text,
  active            boolean not null default true,
  created_by        uuid default auth.uid() references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index recipes_product_idx on public.recipes (product_id);

create table public.recipe_items (
  id            uuid primary key default gen_random_uuid(),
  recipe_id     uuid not null references public.recipes(id) on delete cascade,
  ingredient_id uuid not null references public.products(id),
  quantity      numeric(14,4) not null check (quantity > 0),  -- na unidade de estoque do ingrediente
  notes         text,
  unique (recipe_id, ingredient_id)
);

create table public.production_orders (
  id              uuid primary key default gen_random_uuid(),
  order_number    bigint generated always as identity,
  production_date date not null default public.sp_today(),
  responsible     text,
  status          text not null default 'planejado' check (status in ('planejado','em_producao','concluido','cancelado')),
  notes           text,
  started_at      timestamptz,
  completed_at    timestamptz,
  completed_by    uuid references auth.users(id) on delete set null,
  cancelled_at    timestamptz,
  cancel_reason   text,
  created_by      uuid default auth.uid() references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index production_orders_date_idx on public.production_orders (production_date desc);

create table public.production_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.production_orders(id) on delete cascade,
  recipe_id    uuid not null references public.recipes(id),
  product_id   uuid not null references public.products(id),
  planned_qty  numeric(14,3) not null check (planned_qty > 0),
  produced_qty numeric(14,3) not null default 0 check (produced_qty >= 0),
  total_cost   numeric(14,2) not null default 0,
  unit_cost    numeric(14,4) not null default 0,
  notes        text
);
create index production_items_order_idx on public.production_items (order_id);
create index production_items_product_idx on public.production_items (product_id);

-- ---------------------------------------------------------------------
-- Desperdícios
-- ---------------------------------------------------------------------
create table public.waste_records (
  id             uuid primary key default gen_random_uuid(),
  product_id     uuid not null references public.products(id),
  quantity       numeric(14,3) not null check (quantity > 0),
  unit           text not null,
  reason         text not null check (reason in ('vencido','erro_producao','danificado','sobra_producao','armazenamento','outros')),
  reason_detail  text,
  waste_date     date not null default public.sp_today(),
  responsible    text,
  unit_cost      numeric(14,4) not null default 0,
  estimated_loss numeric(14,2) not null default 0,
  source_type    text not null default 'manual' check (source_type in ('manual','feira','devolucao')),
  source_id      uuid,
  stock_deducted boolean not null default true,
  status         text not null default 'ativo' check (status in ('ativo','estornado')),
  reversed_at    timestamptz,
  reverse_reason text,
  created_by     uuid default auth.uid() references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index waste_records_date_idx on public.waste_records (waste_date desc);
create index waste_records_product_idx on public.waste_records (product_id);

-- ---------------------------------------------------------------------
-- Notas fiscais
-- ---------------------------------------------------------------------
create table public.invoices (
  id                uuid primary key default gen_random_uuid(),
  direction         text not null check (direction in ('entrada','saida')),
  model             text not null default 'NF-e' check (model in ('NF-e','NFC-e','NFS-e','outro')),
  number            text,
  series            text,
  access_key        text,
  issue_date        date,
  supplier_id       uuid references public.suppliers(id) on delete set null,
  customer_name     text,
  customer_document text,
  amount            numeric(14,2) not null default 0 check (amount >= 0),
  status            text not null default 'cadastrada' check (status in
                      ('cadastrada','aguardando_envio','enviada','autorizada','rejeitada','cancelada')),
  purchase_id       uuid references public.purchases(id) on delete set null,
  sale_id           uuid references public.sales(id) on delete set null,
  xml_path          text,
  pdf_path          text,
  provider          text,
  provider_ref      text,
  provider_message  text,
  provider_response jsonb,
  authorized_at     timestamptz,
  notes             text,
  created_by        uuid default auth.uid() references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index invoices_issue_idx on public.invoices (issue_date desc);
create unique index invoices_access_key_uk on public.invoices (access_key) where access_key is not null and access_key <> '';

-- ---------------------------------------------------------------------
-- Funcionários e folha
-- ---------------------------------------------------------------------
create table public.employees (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (length(trim(name)) > 0),
  role_title       text,
  admission_date   date,
  termination_date date,
  salary           numeric(14,2) not null default 0 check (salary >= 0),
  contract_type    text not null default 'clt' check (contract_type in ('clt','pj','temporario','estagio','diarista','informal')),
  status           text not null default 'ativo' check (status in ('ativo','ferias','afastado','desligado')),
  document         text,
  phone            text,
  email            text,
  pix_key          text,
  profile_id       uuid references public.profiles(id) on delete set null,
  notes            text,
  created_by       uuid default auth.uid() references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.payroll_records (
  id                       uuid primary key default gen_random_uuid(),
  employee_id              uuid not null references public.employees(id),
  reference_month          date not null,  -- primeiro dia do mês de referência
  type                     text not null check (type in
                             ('salario','adiantamento','bonus','hora_extra','vale_transporte','vale_alimentacao','desconto','outro')),
  description              text,
  amount                   numeric(14,2) not null check (amount > 0),
  payment_date             date,
  payment_method           text,
  status                   text not null default 'pendente' check (status in ('pendente','pago','cancelado')),
  receipt_path             text,
  financial_transaction_id uuid references public.financial_transactions(id),
  notes                    text,
  cancel_reason            text,
  created_by               uuid default auth.uid() references auth.users(id) on delete set null,
  created_at               timestamptz not null default now()
);
create index payroll_records_employee_idx on public.payroll_records (employee_id, reference_month desc);

-- ---------------------------------------------------------------------
-- Auditoria
-- ---------------------------------------------------------------------
create table public.audit_logs (
  id         bigint generated always as identity primary key,
  table_name text not null,
  record_id  text,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb,
  user_id    uuid,
  user_email text,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_table_idx on public.audit_logs (table_name, record_id);
