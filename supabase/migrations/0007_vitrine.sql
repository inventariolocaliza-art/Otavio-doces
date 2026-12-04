-- =====================================================================
-- OTÁVIO GESTÃO — 0007: Vitrine e cardápio público
--
-- O saldo de cada produto (current_qty) passa a ser dividido em dois lugares:
--   vitrine  = showcase_qty
--   estoque  = current_qty - showcase_qty
-- Regras:
--   • Entradas (compra, produção, devolução...) sempre entram no ESTOQUE.
--   • Vendas da loja baixam primeiro da VITRINE e, se faltar, do estoque.
--   • As demais saídas (produção, feira, desperdício, ajuste...) baixam primeiro do
--     ESTOQUE; a vitrine só é reduzida se o saldo total ficar menor que ela.
--   • Repor / retirar / contar a vitrine é feito por showcase_move, com histórico
--     próprio (showcase_movements) — não altera o saldo total nem os relatórios.
--   • public_menu() é a ÚNICA leitura liberada sem login (site do cardápio).
-- =====================================================================

alter table public.products add column if not exists showcase_qty numeric(14,3) not null default 0;
alter table public.products drop constraint if exists products_showcase_qty_check;
alter table public.products add constraint products_showcase_qty_check check (showcase_qty >= 0);

-- Histórico da vitrine (transferências entre estoque e vitrine)
create table if not exists public.showcase_movements (
  id             uuid primary key default gen_random_uuid(),
  product_id     uuid not null references public.products(id),
  movement_type  text not null check (movement_type in ('repor','retirar','contagem','venda','baixa_automatica')),
  quantity       numeric(14,3) not null check (quantity <> 0),   -- com sinal: + entrou na vitrine / - saiu
  showcase_after numeric(14,3) not null,
  reference_type text,
  reference_id   uuid,
  notes          text,
  created_by     uuid default auth.uid() references auth.users(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists showcase_movements_product_idx on public.showcase_movements (product_id, created_at desc);

alter table public.showcase_movements enable row level security;
create policy "showcase_movements_select" on public.showcase_movements for select to authenticated
  using (public.has_any_module('estoque', 'vendas'));
-- sem políticas de escrita: só as funções abaixo gravam

-- ---------------------------------------------------------------------
-- Guarda: a vitrine, assim como o saldo, só muda por movimentação
-- ---------------------------------------------------------------------
create or replace function public.trg_products_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.current_qty < 0 then
      raise exception 'O saldo inicial do produto não pode ser negativo.';
    end if;
    new.showcase_qty := 0;   -- produto novo começa com tudo no estoque
    return new;
  end if;
  if (new.current_qty is distinct from old.current_qty or new.showcase_qty is distinct from old.showcase_qty)
     and coalesce(current_setting('app.stock_op', true), 'off') <> 'on' then
    raise exception 'O saldo de estoque só pode ser alterado por movimentações (entrada, saída, ajuste ou inventário).';
  end if;
  if new.kind is distinct from old.kind and exists (select 1 from stock_movements where product_id = old.id and movement_type <> 'saldo_inicial') then
    raise exception 'Não é possível alterar o tipo de um produto que já possui movimentações.';
  end if;
  if new.unit is distinct from old.unit and exists (select 1 from stock_movements where product_id = old.id and movement_type <> 'saldo_inicial') then
    raise exception 'Não é possível alterar a unidade de medida de um produto que já possui movimentações.';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Movimentação de estoque (mesma regra de antes + divisão vitrine/estoque)
-- ---------------------------------------------------------------------
create or replace function public.fn_stock_move(
  p_product uuid, p_delta numeric, p_type text, p_unit_cost numeric,
  p_ref_type text, p_ref_id uuid, p_notes text,
  p_allow_negative boolean default false, p_update_cost boolean default false)
returns numeric language plpgsql security definer set search_path = public as $$
declare v products%rowtype; v_new numeric; v_cost numeric; v_show numeric;
begin
  if p_delta is null or p_delta = 0 then return null; end if;
  select * into v from products where id = p_product for update;
  if not found then raise exception 'Produto não encontrado.'; end if;

  v_new := v.current_qty + p_delta;
  -- só saídas são barradas: uma entrada sempre melhora o saldo, mesmo que ele continue negativo
  if p_delta < 0 and v_new < 0 and not (coalesce(p_allow_negative, false) and public.can_allow_negative()) then
    raise exception 'ESTOQUE_INSUFICIENTE: "%" tem % % em estoque e a operação precisa de % %.',
      v.name, fn_qty(v.current_qty), v.unit, fn_qty(abs(p_delta)), v.unit;
  end if;

  v_cost := v.avg_cost;
  if p_update_cost and p_delta > 0 and p_unit_cost is not null then
    if v.current_qty <= 0 then
      v_cost := p_unit_cost;
    else
      v_cost := round((v.current_qty * v.avg_cost + p_delta * p_unit_cost) / (v.current_qty + p_delta), 4);
    end if;
  end if;

  -- vitrine: vendas saem dela primeiro; o resto sai do estoque primeiro
  v_show := v.showcase_qty;
  if p_delta < 0 then
    if p_type = 'venda' then
      v_show := greatest(v_show + p_delta, 0);
    end if;
    v_show := least(v_show, greatest(v_new, 0));
  end if;

  perform set_config('app.stock_op', 'on', true);
  update products set current_qty = v_new, avg_cost = v_cost, showcase_qty = v_show where id = p_product;
  perform set_config('app.stock_op', 'off', true);

  insert into stock_movements (product_id, movement_type, quantity, unit_cost, balance_after, reference_type, reference_id, notes, created_by)
  values (p_product, p_type, p_delta, coalesce(p_unit_cost, v.avg_cost), v_new, p_ref_type, p_ref_id, p_notes, auth.uid());

  if v_show <> v.showcase_qty then
    insert into showcase_movements (product_id, movement_type, quantity, showcase_after, reference_type, reference_id, notes, created_by)
    values (p_product, case when p_type = 'venda' then 'venda' else 'baixa_automatica' end,
            v_show - v.showcase_qty, v_show, p_ref_type, p_ref_id, p_notes, auth.uid());
  end if;
  return v_new;
end $$;
revoke execute on function public.fn_stock_move(uuid, numeric, text, numeric, text, uuid, text, boolean, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Vitrine: repor (estoque → vitrine), retirar (vitrine → estoque) ou contar
-- p_kind: 'repor' | 'retirar' | 'contagem' (p_qty = quantidade real na vitrine)
-- ---------------------------------------------------------------------
create or replace function public.showcase_move(p_product uuid, p_kind text, p_qty numeric, p_notes text default null)
returns numeric language plpgsql security definer set search_path = public as $$
declare v products%rowtype; v_new numeric; v_stock numeric;
begin
  if not public.has_any_module('estoque', 'vendas') then
    raise exception 'Acesso negado: você não tem permissão para movimentar a vitrine.' using errcode = '42501';
  end if;
  if p_qty is null or p_qty < 0 then raise exception 'Informe uma quantidade válida.'; end if;
  select * into v from products where id = p_product for update;
  if not found then raise exception 'Produto não encontrado.'; end if;
  if not v.active then raise exception 'Produto inativo.'; end if;
  if v.kind not in ('produto_acabado', 'mercadoria') then
    raise exception 'Só produtos acabados e mercadorias vão para a vitrine.';
  end if;
  v_stock := greatest(v.current_qty, 0) - v.showcase_qty;

  if p_kind = 'repor' then
    if p_qty = 0 then raise exception 'A quantidade deve ser maior que zero.'; end if;
    if p_qty > v_stock then
      raise exception 'ESTOQUE_INSUFICIENTE: "%" tem só % % no estoque para levar à vitrine.', v.name, fn_qty(v_stock), v.unit;
    end if;
    v_new := v.showcase_qty + p_qty;
  elsif p_kind = 'retirar' then
    if p_qty = 0 then raise exception 'A quantidade deve ser maior que zero.'; end if;
    if p_qty > v.showcase_qty then
      raise exception 'A vitrine tem só % % de "%".', fn_qty(v.showcase_qty), v.unit, v.name;
    end if;
    v_new := v.showcase_qty - p_qty;
  elsif p_kind = 'contagem' then
    if p_qty > greatest(v.current_qty, 0) then
      raise exception 'A contagem (% %) é maior que o saldo total de "%" (% %). Ajuste o estoque primeiro.',
        fn_qty(p_qty), v.unit, v.name, fn_qty(v.current_qty), v.unit;
    end if;
    v_new := p_qty;
    if v_new = v.showcase_qty then raise exception 'A quantidade informada é igual à da vitrine.'; end if;
  else
    raise exception 'Tipo de movimentação inválido.';
  end if;

  perform set_config('app.stock_op', 'on', true);
  update products set showcase_qty = v_new where id = p_product;
  perform set_config('app.stock_op', 'off', true);

  insert into showcase_movements (product_id, movement_type, quantity, showcase_after, reference_type, notes, created_by)
  values (p_product, p_kind, v_new - v.showcase_qty, v_new, 'manual', nullif(trim(p_notes), ''), auth.uid());
  return v_new;
end $$;
revoke execute on function public.showcase_move(uuid, text, numeric, text) from public, anon;
grant execute on function public.showcase_move(uuid, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------
-- Cardápio público (sem login). Devolve apenas o que pode ser exibido:
-- nada de custo, fornecedor ou código interno.
-- ---------------------------------------------------------------------
create or replace function public.public_menu()
returns table (
  id uuid, name text, category text, unit text, sale_price numeric, image_path text,
  showcase_qty numeric, stock_qty numeric, updated_at timestamptz
) language sql stable security definer set search_path = public as $$
  select p.id, p.name, c.name, p.unit, p.sale_price, p.image_path,
         p.showcase_qty,
         greatest(greatest(p.current_qty, 0) - p.showcase_qty, 0),
         p.updated_at
    from products p
    left join product_categories c on c.id = p.category_id
   where p.active and p.kind in ('produto_acabado', 'mercadoria')
   order by c.name nulls last, p.name
$$;
grant execute on function public.public_menu() to anon, authenticated;
