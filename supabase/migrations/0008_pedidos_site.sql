-- =====================================================================
-- OTÁVIO GESTÃO — 0008: Pedidos pelo site (cardápio público)
--
-- • O cliente monta o pedido no cardápio (/cardapio), sem login, e ele cai aqui
--   (web_orders / web_order_items) para a equipe ver em Vendas → Pedidos do site.
-- • O site também abre o WhatsApp do cliente com o resumo pronto para a loja.
-- • Preços e disponibilidade vêm SEMPRE do banco (o navegador só manda produto e quantidade)
--   e só dá para pedir o que está na VITRINE.
-- • O pedido não mexe no estoque: só quando a equipe o conclui ele vira uma venda
--   (sale_create), que baixa a vitrine/estoque e lança no financeiro.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Configurações da loja (uma linha só)
-- ---------------------------------------------------------------------
create table if not exists public.store_settings (
  id              int primary key default 1 check (id = 1),
  whatsapp_number text,                       -- só dígitos, com DDI e DDD: 5511999998888
  accept_orders   boolean not null default true,
  updated_at      timestamptz not null default now()
);
insert into public.store_settings (id) values (1) on conflict (id) do nothing;

alter table public.store_settings enable row level security;
create policy "store_settings_select" on public.store_settings for select to authenticated using (true);
create policy "store_settings_update" on public.store_settings for update to authenticated
  using (public.is_owner() or public.has_module('configuracoes'));

-- ---------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------
create table if not exists public.web_orders (
  id             uuid primary key default gen_random_uuid(),
  order_number   bigint generated always as identity,
  customer_name  text not null,
  customer_phone text not null,
  fulfillment    text not null default 'retirada' check (fulfillment in ('retirada', 'entrega')),
  address        text,
  notes          text,
  total          numeric(14,2) not null default 0,
  status         text not null default 'novo' check (status in ('novo', 'confirmado', 'pronto', 'concluido', 'cancelado')),
  sale_id        uuid references public.sales(id),
  cancel_reason  text,
  handled_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists web_orders_created_idx on public.web_orders (created_at desc);
create index if not exists web_orders_status_idx on public.web_orders (status);
create index if not exists web_orders_phone_idx on public.web_orders (customer_phone, created_at desc);

create table if not exists public.web_order_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.web_orders(id) on delete cascade,
  product_id   uuid not null references public.products(id),
  product_name text not null,
  unit         text not null,
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_price   numeric(14,2) not null check (unit_price >= 0),
  total        numeric(14,2) not null
);
create index if not exists web_order_items_order_idx on public.web_order_items (order_id);

alter table public.web_orders enable row level security;
alter table public.web_order_items enable row level security;
create policy "web_orders_select" on public.web_orders for select to authenticated using (public.has_module('vendas'));
create policy "web_order_items_select" on public.web_order_items for select to authenticated using (public.has_module('vendas'));
-- sem políticas de escrita: só as funções abaixo gravam

-- ---------------------------------------------------------------------
-- Site: dados públicos da loja (WhatsApp e se aceita pedidos)
-- ---------------------------------------------------------------------
create or replace function public.public_store_info()
returns table (whatsapp_number text, accept_orders boolean)
language sql stable security definer set search_path = public as $$
  select s.whatsapp_number, s.accept_orders from store_settings s where s.id = 1
$$;
grant execute on function public.public_store_info() to anon, authenticated;

-- ---------------------------------------------------------------------
-- Site: registrar pedido (sem login)
-- p = { customer_name, customer_phone, fulfillment, address, notes,
--       items: [{ product_id, quantity }] }
-- ---------------------------------------------------------------------
create or replace function public.public_order_create(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text; v_phone text; v_ful text; v_addr text; v_notes text;
  v_order uuid; v_num bigint; v_total numeric := 0; it jsonb; v_prod products%rowtype; v_qty numeric;
  v_lines jsonb := '[]'::jsonb;
begin
  if not coalesce((select accept_orders from store_settings where id = 1), true) then
    raise exception 'No momento não estamos recebendo pedidos pelo site.';
  end if;

  v_name  := left(trim(coalesce(p->>'customer_name', '')), 80);
  v_phone := left(regexp_replace(coalesce(p->>'customer_phone', ''), '\D', '', 'g'), 15);
  v_ful   := coalesce(nullif(p->>'fulfillment', ''), 'retirada');
  v_addr  := left(nullif(trim(coalesce(p->>'address', '')), ''), 300);
  v_notes := left(nullif(trim(coalesce(p->>'notes', '')), ''), 500);

  if length(v_name) < 2 then raise exception 'Informe seu nome.'; end if;
  if length(v_phone) < 10 then raise exception 'Informe um telefone/WhatsApp com DDD.'; end if;
  if v_ful not in ('retirada', 'entrega') then raise exception 'Forma de entrega inválida.'; end if;
  if v_ful = 'entrega' and v_addr is null then raise exception 'Informe o endereço para entrega.'; end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'Escolha ao menos um doce.';
  end if;
  if jsonb_array_length(p->'items') > 40 then raise exception 'Pedido com itens demais.'; end if;

  -- proteção simples contra abuso: no máximo 5 pedidos por telefone por hora
  if (select count(*) from web_orders where customer_phone = v_phone and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Recebemos vários pedidos deste telefone agora há pouco. Fale com a gente pelo WhatsApp.';
  end if;

  -- valida todos os itens antes de criar o pedido (assim a numeração não "pula" em pedidos recusados)
  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := nullif(it->>'quantity', '')::numeric;
    if v_qty is null or v_qty <= 0 or v_qty > 999 then raise exception 'Quantidade inválida.'; end if;
    select * into v_prod from products where id = nullif(it->>'product_id', '')::uuid;
    if not found or not v_prod.active or v_prod.kind not in ('produto_acabado', 'mercadoria') then
      raise exception 'Um dos doces não está mais disponível. Atualize o cardápio.';
    end if;
    if v_prod.sale_price is null then
      raise exception '"%" está sem preço no momento. Fale com a gente pelo WhatsApp.', v_prod.name;
    end if;
    if v_qty > v_prod.showcase_qty then
      raise exception 'Temos só % % de "%" na vitrine agora.', fn_qty(greatest(v_prod.showcase_qty, 0)), v_prod.unit, v_prod.name;
    end if;
  end loop;
  if (select count(distinct x->>'product_id') from jsonb_array_elements(p->'items') x) <> jsonb_array_length(p->'items') then
    raise exception 'Doce repetido no pedido.';
  end if;

  insert into web_orders (customer_name, customer_phone, fulfillment, address, notes)
  values (v_name, v_phone, v_ful, case when v_ful = 'entrega' then v_addr end, v_notes)
  returning id, order_number into v_order, v_num;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := (it->>'quantity')::numeric;
    select * into v_prod from products where id = (it->>'product_id')::uuid;
    insert into web_order_items (order_id, product_id, product_name, unit, quantity, unit_price, total)
    values (v_order, v_prod.id, v_prod.name, v_prod.unit, v_qty, v_prod.sale_price, round(v_qty * v_prod.sale_price, 2));
    v_total := v_total + round(v_qty * v_prod.sale_price, 2);
    v_lines := v_lines || jsonb_build_object('name', v_prod.name, 'unit', v_prod.unit, 'quantity', v_qty,
                                             'unit_price', v_prod.sale_price, 'total', round(v_qty * v_prod.sale_price, 2));
  end loop;

  update web_orders set total = v_total where id = v_order;
  return jsonb_build_object('id', v_order, 'order_number', v_num, 'total', v_total, 'items', v_lines);
end $$;
revoke execute on function public.public_order_create(jsonb) from public;
grant execute on function public.public_order_create(jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Sistema: andamento do pedido (confirmado → pronto) ou cancelamento
-- ---------------------------------------------------------------------
create or replace function public.web_order_set_status(p_id uuid, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare o web_orders%rowtype;
begin
  perform require_module('vendas');
  select * into o from web_orders where id = p_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if o.status in ('concluido', 'cancelado') then raise exception 'Este pedido já foi encerrado.'; end if;
  if p_status not in ('novo', 'confirmado', 'pronto', 'cancelado') then raise exception 'Situação inválida.'; end if;
  if p_status = 'cancelado' and nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'Informe o motivo do cancelamento.';
  end if;
  update web_orders
     set status = p_status, handled_by = auth.uid(), updated_at = now(),
         cancel_reason = case when p_status = 'cancelado' then trim(p_reason) end
   where id = p_id;
end $$;
revoke execute on function public.web_order_set_status(uuid, text, text) from public, anon;
grant execute on function public.web_order_set_status(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Sistema: concluir o pedido = registrar a venda (baixa vitrine/estoque + financeiro)
-- ---------------------------------------------------------------------
create or replace function public.web_order_complete(p_id uuid, p_payment_method text, p_is_paid boolean default true,
                                                     p_due_date date default null, p_allow_negative boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare o web_orders%rowtype; v_sale uuid;
begin
  perform require_module('vendas');
  select * into o from web_orders where id = p_id for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  if o.status in ('concluido', 'cancelado') then raise exception 'Este pedido já foi encerrado.'; end if;

  v_sale := sale_create(jsonb_build_object(
    'origin', case when o.fulfillment = 'entrega' then 'delivery' else 'encomenda' end,
    'customer_name', o.customer_name,
    'customer_phone', o.customer_phone,
    'payment_method', p_payment_method,
    'is_paid', coalesce(p_is_paid, true),
    'due_date', coalesce(p_due_date::text, ''),
    'notes', concat_ws(' · ', 'Pedido do site nº ' || o.order_number, o.notes,
                       case when o.fulfillment = 'entrega' then 'Entrega: ' || o.address end),
    'items', (select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'quantity', i.quantity, 'unit_price', i.unit_price))
                from web_order_items i where i.order_id = o.id)
  ), p_allow_negative);

  update web_orders set status = 'concluido', sale_id = v_sale, handled_by = auth.uid(), updated_at = now() where id = p_id;
  return v_sale;
end $$;
revoke execute on function public.web_order_complete(uuid, text, boolean, date, boolean) from public, anon;
grant execute on function public.web_order_complete(uuid, text, boolean, date, boolean) to authenticated;
