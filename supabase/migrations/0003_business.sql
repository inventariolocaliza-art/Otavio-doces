-- =====================================================================
-- OTÁVIO GESTÃO — 0003: Regras de negócio (operações atômicas)
-- Cada função roda em uma única transação: ou tudo é gravado, ou nada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilitários internos (não expostos ao frontend)
-- ---------------------------------------------------------------------
create or replace function public.fn_sys_on()
returns void language plpgsql as $$
begin perform set_config('app.sys_op', 'on', true); end $$;

create or replace function public.fn_qty(p numeric)
returns text language sql immutable as $$
  select replace(trim(trailing '.' from trim(trailing '0' from (round(p, 3))::text)), '.', ',')
$$;

create or replace function public.fn_category_id(p_name text, p_type text, p_in_result boolean default true)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from financial_categories where lower(name) = lower(p_name) and type = p_type;
  if v_id is null then
    insert into financial_categories (name, type, in_result, is_system) values (p_name, p_type, p_in_result, true)
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- Movimentação de estoque: ÚNICO ponto que altera saldo de produtos.
create or replace function public.fn_stock_move(
  p_product uuid, p_delta numeric, p_type text, p_unit_cost numeric,
  p_ref_type text, p_ref_id uuid, p_notes text,
  p_allow_negative boolean default false, p_update_cost boolean default false)
returns numeric language plpgsql security definer set search_path = public as $$
declare v products%rowtype; v_new numeric; v_cost numeric;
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

  perform set_config('app.stock_op', 'on', true);
  update products set current_qty = v_new, avg_cost = v_cost where id = p_product;
  perform set_config('app.stock_op', 'off', true);

  insert into stock_movements (product_id, movement_type, quantity, unit_cost, balance_after, reference_type, reference_id, notes, created_by)
  values (p_product, p_type, p_delta, coalesce(p_unit_cost, v.avg_cost), v_new, p_ref_type, p_ref_id, p_notes, auth.uid());
  return v_new;
end $$;

-- ---------------------------------------------------------------------
-- ESTOQUE
-- ---------------------------------------------------------------------
create or replace function public.stock_manual_move(
  p_product uuid, p_kind text, p_qty numeric, p_unit_cost numeric default null,
  p_notes text default null, p_allow_negative boolean default false)
returns numeric language plpgsql security definer set search_path = public as $$
declare v_cur numeric; v_delta numeric;
begin
  perform require_module('estoque');
  if p_qty is null or p_qty < 0 then raise exception 'Informe uma quantidade válida.'; end if;
  select current_qty into v_cur from products where id = p_product;
  if not found then raise exception 'Produto não encontrado.'; end if;

  if p_kind = 'entrada' then
    if p_qty = 0 then raise exception 'A quantidade deve ser maior que zero.'; end if;
    if p_unit_cost is not null and p_unit_cost < 0 then raise exception 'Custo unitário inválido.'; end if;
    return fn_stock_move(p_product, p_qty, 'entrada_manual', p_unit_cost, 'manual', null, p_notes, false, p_unit_cost is not null);
  elsif p_kind = 'saida' then
    if p_qty = 0 then raise exception 'A quantidade deve ser maior que zero.'; end if;
    return fn_stock_move(p_product, -p_qty, 'saida_manual', null, 'manual', null, p_notes, p_allow_negative, false);
  elsif p_kind = 'ajuste' then
    if coalesce(trim(p_notes), '') = '' then raise exception 'Informe o motivo do ajuste.'; end if;
    v_delta := p_qty - v_cur;
    if v_delta = 0 then raise exception 'O saldo informado é igual ao saldo atual.'; end if;
    return fn_stock_move(p_product, v_delta, case when v_delta > 0 then 'ajuste_entrada' else 'ajuste_saida' end,
                         null, 'ajuste', null, p_notes, false, false);
  end if;
  raise exception 'Tipo de movimentação inválido.';
end $$;

-- Inventário físico: p_items = [{product_id, counted_qty}]
create or replace function public.inventory_apply(p_items jsonb, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; it jsonb; v_cur numeric; v_counted numeric; v_changed int := 0;
begin
  perform require_module('estoque');
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'Nenhum item informado.'; end if;
  insert into inventory_counts (notes) values (p_notes) returning id into v_id;
  for it in select * from jsonb_array_elements(p_items) loop
    v_counted := (it->>'counted_qty')::numeric;
    if v_counted is null then continue; end if;
    if v_counted < 0 then raise exception 'A contagem não pode ser negativa.'; end if;
    select current_qty into v_cur from products where id = (it->>'product_id')::uuid for update;
    if not found then raise exception 'Produto não encontrado no inventário.'; end if;
    if v_counted <> v_cur then
      perform fn_stock_move((it->>'product_id')::uuid, v_counted - v_cur, 'inventario', null, 'inventario', v_id,
                            coalesce('Inventário: ' || p_notes, 'Inventário físico'), false, false);
      v_changed := v_changed + 1;
    end if;
  end loop;
  update inventory_counts set items = v_changed where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------
-- FINANCEIRO
-- ---------------------------------------------------------------------
-- Baixa (pagamento/recebimento) de um lançamento, sincronizando o módulo de origem
create or replace function public.fin_settle(p_id uuid, p_paid_at date default null, p_method text default null)
returns void language plpgsql security definer set search_path = public as $$
declare t financial_transactions%rowtype; v_date date := coalesce(p_paid_at, sp_today());
begin
  perform require_module('financeiro');
  select * into t from financial_transactions where id = p_id for update;
  if not found then raise exception 'Lançamento não encontrado.'; end if;
  if t.is_confidential and not can_payroll() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if t.status <> 'pendente' then raise exception 'Este lançamento não está pendente.'; end if;

  perform fn_sys_on();
  update financial_transactions
     set status = 'pago', paid_at = v_date, payment_method = coalesce(p_method, payment_method)
   where id = p_id;

  if t.source_type = 'compra' then
    update purchases set is_paid = true, paid_at = v_date where id = t.source_id;
  elsif t.source_type = 'venda' then
    update sales set is_paid = true where id = t.source_id;
  elsif t.source_type = 'folha' then
    update payroll_records set status = 'pago', payment_date = v_date,
           payment_method = coalesce(p_method, payment_method) where id = t.source_id;
  elsif t.source_type = 'feira_despesa' then
    update fair_expenses set is_paid = true where id = t.source_id;
  end if;
end $$;

-- Cancelamento de lançamento manual (nunca exclui)
create or replace function public.fin_cancel(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare t financial_transactions%rowtype;
begin
  perform require_module('financeiro');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;
  select * into t from financial_transactions where id = p_id for update;
  if not found then raise exception 'Lançamento não encontrado.'; end if;
  if t.status = 'cancelado' then raise exception 'Lançamento já cancelado.'; end if;
  if t.source_type <> 'manual' then
    raise exception 'Lançamento gerado pelo módulo de origem (%): cancele por lá.', t.source_type;
  end if;
  perform fn_sys_on();
  update financial_transactions set status = 'cancelado', cancelled_at = now(), cancel_reason = p_reason where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- COMPRAS
-- ---------------------------------------------------------------------
create or replace function public.purchase_confirm(p_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare p purchases%rowtype; v_items numeric; v_count int; v_total numeric; v_factor numeric;
        r record; v_tx uuid; v_kind text; v_cat text; v_supplier text;
begin
  perform require_module('compras');
  select * into p from purchases where id = p_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if p.status <> 'rascunho' then raise exception 'Esta compra já está %.', p.status; end if;

  select coalesce(sum(total), 0), count(*) into v_items, v_count from purchase_items where purchase_id = p_id;
  if v_count = 0 then raise exception 'Adicione ao menos um item à compra.'; end if;
  v_total := v_items + p.freight - p.discount;
  if v_total <= 0 then raise exception 'O valor total da compra deve ser maior que zero.'; end if;
  -- frete e desconto rateados proporcionalmente no custo de cada item
  v_factor := case when v_items > 0 then v_total / v_items else 1 end;

  for r in select pi.* from purchase_items pi where pi.purchase_id = p_id loop
    perform fn_stock_move(r.product_id, r.quantity, 'compra', round(r.unit_cost * v_factor, 4),
                          'compra', p_id, 'Compra nº ' || p.purchase_number, false, true);
  end loop;

  select pr.kind into v_kind from purchase_items pi join products pr on pr.id = pi.product_id
   where pi.purchase_id = p_id group by pr.kind order by sum(pi.total) desc limit 1;
  v_cat := case v_kind when 'embalagem' then 'Embalagens' when 'mercadoria' then 'Compras de mercadorias'
                       else 'Compras de ingredientes' end;
  select name into v_supplier from suppliers where id = p.supplier_id;

  perform fn_sys_on();
  insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at,
                                      payment_method, source_type, source_id, counterparty, supplier_id, attachment_path, created_by)
  values ('despesa', fn_category_id(v_cat, 'despesa'),
          'Compra nº ' || p.purchase_number || coalesce(' — ' || v_supplier, ''),
          v_total, p.purchase_date, coalesce(p.due_date, p.purchase_date),
          case when p.is_paid then 'pago' else 'pendente' end,
          case when p.is_paid then coalesce(p.paid_at, p.purchase_date) end,
          p.payment_method, 'compra', p_id, v_supplier, p.supplier_id, p.attachment_path, auth.uid())
  returning id into v_tx;

  update purchases
     set status = 'confirmada', items_total = v_items, total = v_total, financial_transaction_id = v_tx,
         confirmed_at = now(), confirmed_by = auth.uid(),
         paid_at = case when is_paid then coalesce(paid_at, purchase_date) end
   where id = p_id;

  -- Registra a nota fiscal de entrada vinculada (sem duplicar)
  if coalesce(p.invoice_number, '') <> '' or coalesce(p.invoice_key, '') <> '' then
    if not exists (select 1 from invoices where purchase_id = p_id)
       and not (coalesce(p.invoice_key, '') <> '' and exists (select 1 from invoices where access_key = p.invoice_key)) then
      insert into invoices (direction, model, number, access_key, issue_date, supplier_id, customer_name, amount, status, purchase_id, created_by)
      values ('entrada', 'NF-e', p.invoice_number, nullif(p.invoice_key, ''), p.purchase_date, p.supplier_id, v_supplier,
              v_total, 'cadastrada', p_id, auth.uid());
    end if;
  end if;
  return p_id;
end $$;

create or replace function public.purchase_cancel(p_id uuid, p_reason text, p_allow_negative boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare p purchases%rowtype; r record;
begin
  perform require_module('compras');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;
  select * into p from purchases where id = p_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if p.status = 'rascunho' then raise exception 'Rascunhos podem ser simplesmente excluídos.'; end if;
  if p.status = 'cancelada' then raise exception 'Compra já cancelada.'; end if;

  for r in select * from purchase_items where purchase_id = p_id loop
    perform fn_stock_move(r.product_id, -r.quantity, 'cancelamento_compra', r.unit_cost, 'compra', p_id,
                          'Cancelamento da compra nº ' || p.purchase_number || ': ' || p_reason, p_allow_negative, false);
  end loop;

  perform fn_sys_on();
  update financial_transactions set status = 'cancelado', cancelled_at = now(),
         cancel_reason = 'Compra cancelada: ' || p_reason
   where id = p.financial_transaction_id and status <> 'cancelado';
  update purchases set status = 'cancelada', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = p_reason
   where id = p_id;
  update invoices set status = 'cancelada' where purchase_id = p_id and direction = 'entrada';
end $$;

-- ---------------------------------------------------------------------
-- VENDAS
-- ---------------------------------------------------------------------
create or replace function public.sale_create(p jsonb, p_allow_negative boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_sale uuid; v_num bigint; it jsonb; v_prod products%rowtype; v_sub numeric := 0; v_disc numeric;
        v_total numeric; v_tx uuid; v_origin text; v_paid boolean; v_qty numeric; v_price numeric;
        v_idisc numeric; v_itotal numeric; v_date timestamptz;
begin
  perform require_module('vendas');
  v_origin := coalesce(p->>'origin', 'loja');
  if v_origin = 'feira' then raise exception 'Vendas em feiras devem ser registradas no módulo Feiras.'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then raise exception 'Adicione ao menos um produto.'; end if;
  v_date := coalesce(nullif(p->>'sale_date', '')::timestamptz, now());
  v_disc := coalesce(nullif(p->>'discount', '')::numeric, 0);
  v_paid := coalesce((p->>'is_paid')::boolean, true);
  if v_disc < 0 then raise exception 'Desconto inválido.'; end if;
  if not v_paid and nullif(p->>'due_date', '') is null then raise exception 'Informe a data prevista de recebimento.'; end if;

  perform fn_sys_on();
  insert into sales (sale_date, origin, customer_name, customer_phone, delivery_date, payment_method, discount, is_paid, due_date, notes)
  values (v_date, v_origin, nullif(p->>'customer_name', ''), nullif(p->>'customer_phone', ''),
          nullif(p->>'delivery_date', '')::date, p->>'payment_method', v_disc, v_paid,
          nullif(p->>'due_date', '')::date, nullif(p->>'notes', ''))
  returning id, sale_number into v_sale, v_num;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := (it->>'quantity')::numeric;
    v_price := (it->>'unit_price')::numeric;
    v_idisc := coalesce(nullif(it->>'discount', '')::numeric, 0);
    if v_qty is null or v_qty <= 0 then raise exception 'Quantidade inválida em um dos itens.'; end if;
    if v_price is null or v_price < 0 then raise exception 'Preço inválido em um dos itens.'; end if;
    v_itotal := round(v_qty * v_price - v_idisc, 2);
    if v_itotal < 0 then raise exception 'O desconto de um item é maior que o seu valor.'; end if;
    select * into v_prod from products where id = (it->>'product_id')::uuid for update;
    if not found or not v_prod.active then raise exception 'Produto inválido ou inativo.'; end if;

    insert into sale_items (sale_id, product_id, quantity, unit_price, discount, total, unit_cost)
    values (v_sale, v_prod.id, v_qty, v_price, v_idisc, v_itotal, v_prod.avg_cost);
    perform fn_stock_move(v_prod.id, -v_qty, 'venda', v_prod.avg_cost, 'venda', v_sale, 'Venda nº ' || v_num,
                          p_allow_negative, false);
    v_sub := v_sub + v_itotal;
  end loop;

  v_total := v_sub - v_disc;
  if v_total < 0 then raise exception 'O desconto é maior que o subtotal da venda.'; end if;

  if v_total > 0 then
    insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at,
                                        payment_method, source_type, source_id, counterparty, created_by)
    values ('receita', fn_category_id('Vendas', 'receita'), 'Venda nº ' || v_num || coalesce(' — ' || nullif(p->>'customer_name', ''), ''),
            v_total, (v_date at time zone 'America/Sao_Paulo')::date,
            coalesce(nullif(p->>'due_date', '')::date, (v_date at time zone 'America/Sao_Paulo')::date),
            case when v_paid then 'pago' else 'pendente' end,
            case when v_paid then (v_date at time zone 'America/Sao_Paulo')::date end,
            p->>'payment_method', 'venda', v_sale, nullif(p->>'customer_name', ''), auth.uid())
    returning id into v_tx;
  end if;

  update sales set subtotal = v_sub, total = v_total, financial_transaction_id = v_tx where id = v_sale;
  return v_sale;
end $$;

create or replace function public.sale_cancel(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare s sales%rowtype; r record; v_fair_status text;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;
  select * into s from sales where id = p_id for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if s.stock_from_fair then perform require_module('feiras'); else perform require_module('vendas'); end if;
  if s.status = 'cancelada' then raise exception 'Venda já cancelada.'; end if;
  if s.status <> 'concluida' then raise exception 'Venda com devolução registrada não pode ser cancelada.'; end if;

  perform fn_sys_on();
  if s.stock_from_fair then
    select status into v_fair_status from fairs where id = s.fair_id for update;
    if v_fair_status = 'encerrada' then raise exception 'A feira já foi encerrada: não é possível cancelar a venda.'; end if;
    update fair_sales set cancelled = true where sale_id = p_id;
  else
    for r in select * from sale_items where sale_id = p_id loop
      perform fn_stock_move(r.product_id, r.quantity, 'cancelamento_venda', r.unit_cost, 'venda', p_id,
                            'Cancelamento da venda nº ' || s.sale_number || ': ' || p_reason, false, false);
    end loop;
  end if;

  update financial_transactions set status = 'cancelado', cancelled_at = now(), cancel_reason = 'Venda cancelada: ' || p_reason
   where id = s.financial_transaction_id and status <> 'cancelado';
  update sales set status = 'cancelada', cancel_reason = p_reason, cancelled_at = now(), cancelled_by = auth.uid() where id = p_id;
end $$;

-- Devolução parcial ou total: p_items = [{sale_item_id, quantity}]
create or replace function public.sale_return(p_id uuid, p_items jsonb, p_restock boolean, p_reason text)
returns numeric language plpgsql security definer set search_path = public as $$
declare s sales%rowtype; it jsonb; si sale_items%rowtype; v_qty numeric; v_ratio numeric; v_refund numeric := 0;
        v_part numeric; t financial_transactions%rowtype; v_unit text; v_open numeric;
begin
  perform require_module('vendas');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo da devolução.'; end if;
  select * into s from sales where id = p_id for update;
  if not found then raise exception 'Venda não encontrada.'; end if;
  if s.status not in ('concluida','devolvida_parcial') then raise exception 'Esta venda não aceita devolução (status: %).', s.status; end if;
  if s.stock_from_fair then raise exception 'Vendas de feira devem ser canceladas antes do fechamento da feira.'; end if;
  v_ratio := case when s.subtotal > 0 then s.total / s.subtotal else 0 end;

  perform fn_sys_on();
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_qty := (it->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then continue; end if;
    select * into si from sale_items where id = (it->>'sale_item_id')::uuid and sale_id = p_id for update;
    if not found then raise exception 'Item da venda não encontrado.'; end if;
    if v_qty > si.quantity - si.returned_qty then
      raise exception 'Quantidade devolvida maior que a disponível para devolução (máx. %).', fn_qty(si.quantity - si.returned_qty);
    end if;
    v_part := round(si.total / si.quantity * v_qty * v_ratio, 2);
    v_refund := v_refund + v_part;
    update sale_items set returned_qty = returned_qty + v_qty where id = si.id;
    if p_restock then
      perform fn_stock_move(si.product_id, v_qty, 'devolucao_venda', si.unit_cost, 'venda', p_id,
                            'Devolução da venda nº ' || s.sale_number || ': ' || p_reason, false, false);
    else
      select unit into v_unit from products where id = si.product_id;
      insert into waste_records (product_id, quantity, unit, reason, reason_detail, waste_date, unit_cost, estimated_loss,
                                 source_type, source_id, stock_deducted, created_by)
      values (si.product_id, v_qty, v_unit, 'danificado', 'Devolução da venda nº ' || s.sale_number || ': ' || p_reason,
              sp_today(), si.unit_cost, round(si.unit_cost * v_qty, 2), 'devolucao', p_id, false, auth.uid());
    end if;
  end loop;
  if v_refund = 0 and not exists (select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e where (e->>'quantity')::numeric > 0) then
    raise exception 'Informe a quantidade a devolver.';
  end if;

  select coalesce(sum(quantity - returned_qty), 0) into v_open from sale_items where sale_id = p_id;
  update sales set returned_amount = returned_amount + v_refund,
                   status = case when v_open = 0 then 'devolvida' else 'devolvida_parcial' end
   where id = p_id;

  if v_refund > 0 and s.financial_transaction_id is not null then
    select * into t from financial_transactions where id = s.financial_transaction_id for update;
    if t.status = 'pendente' then
      if t.amount - v_refund <= 0 then
        update financial_transactions set status = 'cancelado', cancelled_at = now(), cancel_reason = 'Venda devolvida: ' || p_reason where id = t.id;
      else
        update financial_transactions set amount = amount - v_refund,
               notes = coalesce(notes || E'\n', '') || 'Valor reduzido em ' || v_refund || ' por devolução: ' || p_reason
         where id = t.id;
      end if;
    elsif t.status = 'pago' then
      insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at,
                                          payment_method, source_type, source_id, counterparty, created_by)
      values ('despesa', fn_category_id('Devoluções de vendas', 'despesa', false),
              'Reembolso — devolução da venda nº ' || s.sale_number, v_refund, sp_today(), sp_today(), 'pago', sp_today(),
              s.payment_method, 'devolucao', p_id, s.customer_name, auth.uid());
    end if;
  end if;
  return v_refund;
end $$;

-- ---------------------------------------------------------------------
-- PRODUÇÃO
-- ---------------------------------------------------------------------
-- p_items = [{item_id, produced_qty}]  (quantidade produzida AGORA, somada ao que já foi registrado)
create or replace function public.production_register(p_order uuid, p_items jsonb, p_finalize boolean default false,
                                                      p_allow_negative boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare o production_orders%rowtype; it jsonb; pi production_items%rowtype; rc recipes%rowtype; ri record;
        v_qty numeric; v_factor numeric; v_need numeric; v_cost numeric; v_posted int := 0; v_total_prod numeric;
begin
  perform require_module('producao');
  select * into o from production_orders where id = p_order for update;
  if not found then raise exception 'Ordem de produção não encontrada.'; end if;
  if o.status not in ('planejado','em_producao') then raise exception 'Esta produção já está %.', o.status; end if;

  perform fn_sys_on();
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_qty := nullif(it->>'produced_qty', '')::numeric;
    if v_qty is null or v_qty = 0 then continue; end if;
    if v_qty < 0 then raise exception 'Quantidade produzida inválida.'; end if;
    select * into pi from production_items where id = (it->>'item_id')::uuid and order_id = p_order for update;
    if not found then raise exception 'Item da produção não encontrado.'; end if;
    select * into rc from recipes where id = pi.recipe_id;
    v_factor := v_qty / rc.yield_qty;
    v_cost := 0;
    for ri in select r.ingredient_id, r.quantity, p.avg_cost, p.name
                from recipe_items r join products p on p.id = r.ingredient_id
               where r.recipe_id = rc.id order by p.id loop
      v_need := round(ri.quantity * v_factor, 3);
      if v_need > 0 then
        v_cost := v_cost + v_need * ri.avg_cost;
        perform fn_stock_move(ri.ingredient_id, -v_need, 'producao_consumo', ri.avg_cost, 'producao', p_order,
                              'Produção nº ' || o.order_number || ' — ' || rc.name, p_allow_negative, false);
      end if;
    end loop;
    perform fn_stock_move(pi.product_id, v_qty, 'producao_entrada', round(v_cost / v_qty, 4), 'producao', p_order,
                          'Produção nº ' || o.order_number || ' — ' || rc.name, false, true);
    v_total_prod := pi.produced_qty + v_qty;
    update production_items
       set produced_qty = v_total_prod,
           total_cost = total_cost + round(v_cost, 2),
           unit_cost = round((total_cost + v_cost) / v_total_prod, 4)
     where id = pi.id;
    v_posted := v_posted + 1;
  end loop;

  if p_finalize then
    if not exists (select 1 from production_items where order_id = p_order and produced_qty > 0) then
      raise exception 'Nenhuma quantidade produzida foi registrada. Para desistir, cancele a produção.';
    end if;
    update production_orders set status = 'concluido', completed_at = now(), completed_by = auth.uid(),
           started_at = coalesce(started_at, now()) where id = p_order;
  else
    if v_posted = 0 then raise exception 'Informe a quantidade produzida.'; end if;
    update production_orders set status = 'em_producao', started_at = coalesce(started_at, now()) where id = p_order;
  end if;
end $$;

create or replace function public.production_cancel(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare o production_orders%rowtype;
begin
  perform require_module('producao');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;
  select * into o from production_orders where id = p_order for update;
  if not found then raise exception 'Ordem não encontrada.'; end if;
  if o.status not in ('planejado','em_producao') then raise exception 'Esta produção já está %.', o.status; end if;
  if exists (select 1 from production_items where order_id = p_order and produced_qty > 0) then
    raise exception 'Já existe produção registrada nesta ordem: conclua-a em vez de cancelar.';
  end if;
  perform fn_sys_on();
  update production_orders set status = 'cancelado', cancelled_at = now(), cancel_reason = p_reason where id = p_order;
end $$;

-- ---------------------------------------------------------------------
-- DESPERDÍCIOS
-- ---------------------------------------------------------------------
create or replace function public.waste_register(p jsonb, p_allow_negative boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_prod products%rowtype; v_qty numeric; v_id uuid;
begin
  perform require_module('desperdicios');
  v_qty := (p->>'quantity')::numeric;
  if v_qty is null or v_qty <= 0 then raise exception 'Informe a quantidade perdida.'; end if;
  select * into v_prod from products where id = (p->>'product_id')::uuid for update;
  if not found then raise exception 'Produto não encontrado.'; end if;
  if p->>'reason' = 'outros' and coalesce(trim(p->>'reason_detail'), '') = '' then
    raise exception 'Descreva o motivo da perda.';
  end if;

  insert into waste_records (product_id, quantity, unit, reason, reason_detail, waste_date, responsible, unit_cost,
                             estimated_loss, source_type, stock_deducted, created_by)
  values (v_prod.id, v_qty, v_prod.unit, p->>'reason', nullif(p->>'reason_detail', ''),
          coalesce(nullif(p->>'waste_date', '')::date, sp_today()), nullif(p->>'responsible', ''),
          v_prod.avg_cost, round(v_prod.avg_cost * v_qty, 2), 'manual', true, auth.uid())
  returning id into v_id;

  perform fn_stock_move(v_prod.id, -v_qty, 'desperdicio', v_prod.avg_cost, 'desperdicio', v_id,
                        'Desperdício: ' || (p->>'reason') || coalesce(' — ' || nullif(p->>'reason_detail', ''), ''),
                        p_allow_negative, false);
  return v_id;
end $$;

create or replace function public.waste_reverse(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare w waste_records%rowtype;
begin
  perform require_module('desperdicios');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo do estorno.'; end if;
  select * into w from waste_records where id = p_id for update;
  if not found then raise exception 'Registro não encontrado.'; end if;
  if w.status <> 'ativo' then raise exception 'Registro já estornado.'; end if;
  if w.source_type <> 'manual' then raise exception 'Perdas geradas por feiras ou devoluções não podem ser estornadas aqui.'; end if;
  if w.stock_deducted then
    perform fn_stock_move(w.product_id, w.quantity, 'estorno_desperdicio', w.unit_cost, 'desperdicio', p_id,
                          'Estorno de desperdício: ' || p_reason, false, false);
  end if;
  update waste_records set status = 'estornado', reversed_at = now(), reverse_reason = p_reason where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- FEIRAS
-- ---------------------------------------------------------------------
-- Confirma a saída (ou ajuste) dos produtos da feira em relação ao estoque central
create or replace function public.fair_dispatch(p_fair uuid, p_allow_negative boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare f fairs%rowtype; r fair_products%rowtype; v_delta numeric; v_avg numeric; v_sold numeric; v_count int := 0;
        v_new_cost numeric;
begin
  perform require_module('feiras');
  select * into f from fairs where id = p_fair for update;
  if not found then raise exception 'Feira não encontrada.'; end if;
  if f.status not in ('planejada','em_andamento') then raise exception 'Esta feira está %.', f.status; end if;

  perform fn_sys_on();
  for r in select * from fair_products where fair_id = p_fair and qty_sent <> dispatched_qty for update loop
    v_delta := r.qty_sent - r.dispatched_qty;
    if v_delta > 0 then
      select avg_cost into v_avg from products where id = r.product_id;
      v_new_cost := round((r.dispatched_qty * r.unit_cost + v_delta * v_avg) / r.qty_sent, 4);
      perform fn_stock_move(r.product_id, -v_delta, 'feira_saida', v_avg, 'feira', p_fair,
                            'Saída para a feira: ' || f.name, p_allow_negative, false);
      update fair_products set dispatched_qty = qty_sent, unit_cost = v_new_cost where id = r.id;
    else
      select coalesce(sum(quantity), 0) into v_sold from fair_sales
       where fair_id = p_fair and product_id = r.product_id and not cancelled;
      if r.qty_sent < v_sold then
        raise exception 'Não é possível reduzir o envio abaixo do que já foi vendido (%).', fn_qty(v_sold);
      end if;
      perform fn_stock_move(r.product_id, -v_delta, 'feira_retorno', r.unit_cost, 'feira', p_fair,
                            'Ajuste de envio para a feira: ' || f.name, false, false);
      update fair_products set dispatched_qty = qty_sent where id = r.id;
    end if;
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then raise exception 'Não há quantidades novas para dar saída.'; end if;
  update fairs set status = 'em_andamento' where id = p_fair and status = 'planejada';
  return v_count;
end $$;

-- p = {sold_at, payment_method, items:[{product_id, quantity, unit_price}]}
create or replace function public.fair_sale_register(p_fair uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare f fairs%rowtype; fp fair_products%rowtype; it jsonb; v_sale uuid; v_num bigint; v_qty numeric; v_price numeric;
        v_sold numeric; v_total numeric := 0; v_line numeric; v_date timestamptz; v_tx uuid; v_name text;
begin
  perform require_module('feiras');
  select * into f from fairs where id = p_fair for update;
  if not found then raise exception 'Feira não encontrada.'; end if;
  if f.status <> 'em_andamento' then
    raise exception 'A feira precisa estar em andamento (confirme a saída dos produtos antes de vender).';
  end if;
  if jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then raise exception 'Adicione ao menos um produto.'; end if;
  if coalesce(p->>'payment_method', '') = '' then raise exception 'Informe a forma de pagamento.'; end if;
  v_date := coalesce(nullif(p->>'sold_at', '')::timestamptz, now());

  perform fn_sys_on();
  insert into sales (sale_date, origin, payment_method, is_paid, fair_id, stock_from_fair, notes)
  values (v_date, 'feira', p->>'payment_method', true, p_fair, true, nullif(p->>'notes', ''))
  returning id, sale_number into v_sale, v_num;

  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty := (it->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Quantidade inválida.'; end if;
    select * into fp from fair_products where fair_id = p_fair and product_id = (it->>'product_id')::uuid for update;
    if not found then raise exception 'Este produto não foi levado para a feira.'; end if;
    select coalesce(sum(quantity), 0) into v_sold from fair_sales
     where fair_id = p_fair and product_id = fp.product_id and not cancelled;
    if v_sold + v_qty > fp.dispatched_qty then
      select name into v_name from products where id = fp.product_id;
      raise exception 'Quantidade de "%" maior que a disponível na feira (disponível: %).', v_name, fn_qty(fp.dispatched_qty - v_sold);
    end if;
    v_price := coalesce(nullif(it->>'unit_price', '')::numeric, fp.sale_price);
    if v_price < 0 then raise exception 'Preço inválido.'; end if;
    v_line := round(v_qty * v_price, 2);
    insert into sale_items (sale_id, product_id, quantity, unit_price, total, unit_cost)
    values (v_sale, fp.product_id, v_qty, v_price, v_line, fp.unit_cost);
    insert into fair_sales (fair_id, sale_id, product_id, quantity, unit_price, total, payment_method, sold_at, created_by)
    values (p_fair, v_sale, fp.product_id, v_qty, v_price, v_line, p->>'payment_method', v_date, auth.uid());
    v_total := v_total + v_line;
  end loop;

  if v_total > 0 then
    insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at,
                                        payment_method, source_type, source_id, counterparty, created_by)
    values ('receita', fn_category_id('Vendas', 'receita'), 'Venda nº ' || v_num || ' — Feira: ' || f.name, v_total,
            (v_date at time zone 'America/Sao_Paulo')::date, (v_date at time zone 'America/Sao_Paulo')::date, 'pago',
            (v_date at time zone 'America/Sao_Paulo')::date, p->>'payment_method', 'venda', v_sale, f.name, auth.uid())
    returning id into v_tx;
  end if;
  update sales set subtotal = v_total, total = v_total, financial_transaction_id = v_tx where id = v_sale;
  return v_sale;
end $$;

create or replace function public.fair_expense_add(p_fair uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare f fairs%rowtype; v_id uuid; v_tx uuid; v_amount numeric; v_paid boolean; v_date date; v_label text;
begin
  perform require_module('feiras');
  select * into f from fairs where id = p_fair for update;
  if not found then raise exception 'Feira não encontrada.'; end if;
  if f.status not in ('planejada','em_andamento') then raise exception 'Esta feira está % e não aceita novas despesas.', f.status; end if;
  v_amount := (p->>'amount')::numeric;
  if v_amount is null or v_amount <= 0 then raise exception 'Informe o valor da despesa.'; end if;
  v_paid := coalesce((p->>'is_paid')::boolean, true);
  v_date := coalesce(nullif(p->>'expense_date', '')::date, f.fair_date);
  v_label := case p->>'category' when 'taxa_participacao' then 'Taxa de participação' when 'alimentacao' then 'Alimentação'
                  when 'estacionamento' then 'Estacionamento' when 'materiais' then 'Materiais' else 'Outras despesas' end;

  perform fn_sys_on();
  insert into fair_expenses (fair_id, category, description, amount, expense_date, payment_method, is_paid, created_by)
  values (p_fair, p->>'category', nullif(p->>'description', ''), v_amount, v_date, coalesce(nullif(p->>'payment_method', ''), 'pix'), v_paid, auth.uid())
  returning id into v_id;

  insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at,
                                      payment_method, source_type, source_id, counterparty, created_by)
  values ('despesa', fn_category_id('Despesas de feiras', 'despesa'),
          'Feira ' || f.name || ' — ' || v_label || coalesce(' (' || nullif(p->>'description', '') || ')', ''),
          v_amount, v_date, coalesce(nullif(p->>'due_date', '')::date, v_date),
          case when v_paid then 'pago' else 'pendente' end, case when v_paid then v_date end,
          coalesce(nullif(p->>'payment_method', ''), 'pix'), 'feira_despesa', v_id, f.name, auth.uid())
  returning id into v_tx;
  update fair_expenses set financial_transaction_id = v_tx where id = v_id;
  return v_id;
end $$;

create or replace function public.fair_expense_cancel(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare e fair_expenses%rowtype; v_status text;
begin
  perform require_module('feiras');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo.'; end if;
  select * into e from fair_expenses where id = p_id for update;
  if not found then raise exception 'Despesa não encontrada.'; end if;
  if e.status = 'cancelada' then raise exception 'Despesa já cancelada.'; end if;
  select status into v_status from fairs where id = e.fair_id;
  if v_status = 'encerrada' then raise exception 'A feira já foi encerrada.'; end if;
  perform fn_sys_on();
  update fair_expenses set status = 'cancelada' where id = p_id;
  update financial_transactions set status = 'cancelado', cancelled_at = now(), cancel_reason = p_reason
   where id = e.financial_transaction_id and status <> 'cancelado';
end $$;

-- Fechamento definitivo: p_items = [{id (fair_product_id), qty_returned, qty_lost, qty_damaged}]
create or replace function public.fair_close(p_fair uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f fairs%rowtype; fp fair_products%rowtype; it jsonb; v_ret numeric; v_lost numeric; v_dmg numeric;
        v_sold numeric; v_name text; v_unit text; v_summary jsonb;
begin
  perform require_module('feiras');
  select * into f from fairs where id = p_fair for update;
  if not found then raise exception 'Feira não encontrada.'; end if;
  if f.status <> 'em_andamento' then raise exception 'Somente feiras em andamento podem ser encerradas (status atual: %).', f.status; end if;
  if exists (select 1 from fair_products where fair_id = p_fair and qty_sent <> dispatched_qty) then
    raise exception 'Há quantidades de envio não confirmadas. Confirme a saída ou corrija as quantidades antes de encerrar.';
  end if;

  perform fn_sys_on();
  for fp in select * from fair_products where fair_id = p_fair for update loop
    it := null;
    select e into it from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e where (e->>'id')::uuid = fp.id limit 1;
    v_ret  := coalesce(nullif(it->>'qty_returned', '')::numeric, 0);
    v_lost := coalesce(nullif(it->>'qty_lost', '')::numeric, 0);
    v_dmg  := coalesce(nullif(it->>'qty_damaged', '')::numeric, 0);
    if v_ret < 0 or v_lost < 0 or v_dmg < 0 then raise exception 'Quantidades não podem ser negativas.'; end if;
    select coalesce(sum(quantity), 0) into v_sold from fair_sales where fair_id = p_fair and product_id = fp.product_id and not cancelled;
    select name, unit into v_name, v_unit from products where id = fp.product_id;
    if v_sold + v_ret + v_lost + v_dmg <> fp.dispatched_qty then
      raise exception 'A conferência de "%" não fecha: levado %, vendido %, devolvido %, perdido %, danificado % (diferença: %).',
        v_name, fn_qty(fp.dispatched_qty), fn_qty(v_sold), fn_qty(v_ret), fn_qty(v_lost), fn_qty(v_dmg),
        fn_qty(fp.dispatched_qty - v_sold - v_ret - v_lost - v_dmg);
    end if;

    update fair_products set qty_returned = v_ret, qty_lost = v_lost, qty_damaged = v_dmg where id = fp.id;
    if v_ret > 0 then
      perform fn_stock_move(fp.product_id, v_ret, 'feira_retorno', fp.unit_cost, 'feira', p_fair,
                            'Retorno da feira: ' || f.name, false, true);
    end if;
    if v_lost > 0 then
      insert into waste_records (product_id, quantity, unit, reason, reason_detail, waste_date, responsible, unit_cost,
                                 estimated_loss, source_type, source_id, stock_deducted, created_by)
      values (fp.product_id, v_lost, v_unit, 'outros', 'Perdido na feira: ' || f.name, f.fair_date, f.responsible,
              fp.unit_cost, round(fp.unit_cost * v_lost, 2), 'feira', p_fair, false, auth.uid());
    end if;
    if v_dmg > 0 then
      insert into waste_records (product_id, quantity, unit, reason, reason_detail, waste_date, responsible, unit_cost,
                                 estimated_loss, source_type, source_id, stock_deducted, created_by)
      values (fp.product_id, v_dmg, v_unit, 'danificado', 'Danificado na feira: ' || f.name, f.fair_date, f.responsible,
              fp.unit_cost, round(fp.unit_cost * v_dmg, 2), 'feira', p_fair, false, auth.uid());
    end if;
  end loop;

  select to_jsonb(r) || jsonb_build_object('status', 'encerrada', 'closed_at', now()) into v_summary
    from public.v_fair_results r where r.fair_id = p_fair;
  update fairs set status = 'encerrada', closed_at = now(), closed_by = auth.uid(), closing_summary = v_summary where id = p_fair;
  perform fn_log('fairs', p_fair, 'FECHAMENTO', v_summary);
  return v_summary;
end $$;

-- ---------------------------------------------------------------------
-- FOLHA DE PAGAMENTO
-- ---------------------------------------------------------------------
create or replace function public.payroll_register(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_tx uuid; v_emp employees%rowtype; v_amount numeric; v_status text; v_month date; v_pay date;
        v_label text;
begin
  if not can_payroll() then raise exception 'Acesso negado à folha de pagamento.' using errcode = '42501'; end if;
  select * into v_emp from employees where id = (p->>'employee_id')::uuid;
  if not found then raise exception 'Funcionário não encontrado.'; end if;
  v_amount := (p->>'amount')::numeric;
  if v_amount is null or v_amount <= 0 then raise exception 'Informe o valor.'; end if;
  v_month := date_trunc('month', coalesce(nullif(p->>'reference_month', '')::date, sp_today()))::date;
  v_status := coalesce(nullif(p->>'status', ''), 'pendente');
  v_pay := nullif(p->>'payment_date', '')::date;
  if v_status = 'pago' and v_pay is null then raise exception 'Informe a data do pagamento.'; end if;
  if v_status not in ('pendente','pago') then raise exception 'Status inválido.'; end if;
  v_label := case p->>'type' when 'salario' then 'Salário' when 'adiantamento' then 'Adiantamento' when 'bonus' then 'Bônus'
             when 'hora_extra' then 'Hora extra' when 'vale_transporte' then 'Vale-transporte'
             when 'vale_alimentacao' then 'Vale-alimentação' when 'desconto' then 'Desconto' else 'Outro' end;

  perform fn_sys_on();
  insert into payroll_records (employee_id, reference_month, type, description, amount, payment_date, payment_method, status,
                               receipt_path, notes, created_by)
  values (v_emp.id, v_month, p->>'type', nullif(p->>'description', ''), v_amount,
          case when p->>'type' = 'desconto' then coalesce(v_pay, v_month) else v_pay end,
          nullif(p->>'payment_method', ''), case when p->>'type' = 'desconto' then 'pago' else v_status end,
          nullif(p->>'receipt_path', ''), nullif(p->>'notes', ''), auth.uid())
  returning id into v_id;

  -- Descontos apenas reduzem o líquido do funcionário: não geram saída de caixa.
  if p->>'type' <> 'desconto' then
    insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at,
                                        payment_method, source_type, source_id, counterparty, is_confidential, created_by)
    values ('despesa', fn_category_id('Funcionários', 'despesa'),
            'Folha — ' || v_label || ' — ' || v_emp.name || ' (' || to_char(v_month, 'MM/YYYY') || ')',
            v_amount, coalesce(v_pay, (v_month + interval '1 month - 1 day')::date),
            coalesce(v_pay, nullif(p->>'due_date', '')::date, (v_month + interval '1 month + 4 days')::date),
            v_status, case when v_status = 'pago' then v_pay end, nullif(p->>'payment_method', ''),
            'folha', v_id, v_emp.name, true, auth.uid())
    returning id into v_tx;
    update payroll_records set financial_transaction_id = v_tx where id = v_id;
  end if;
  return v_id;
end $$;

create or replace function public.payroll_pay(p_id uuid, p_date date, p_method text default null, p_receipt text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r payroll_records%rowtype;
begin
  if not can_payroll() then raise exception 'Acesso negado à folha de pagamento.' using errcode = '42501'; end if;
  select * into r from payroll_records where id = p_id for update;
  if not found then raise exception 'Registro não encontrado.'; end if;
  if r.status <> 'pendente' then raise exception 'Este registro não está pendente.'; end if;
  perform fn_sys_on();
  update payroll_records set status = 'pago', payment_date = coalesce(p_date, sp_today()),
         payment_method = coalesce(p_method, payment_method), receipt_path = coalesce(p_receipt, receipt_path)
   where id = p_id;
  update financial_transactions set status = 'pago', paid_at = coalesce(p_date, sp_today()),
         payment_method = coalesce(p_method, payment_method)
   where id = r.financial_transaction_id and status = 'pendente';
end $$;

create or replace function public.payroll_cancel(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare r payroll_records%rowtype;
begin
  if not can_payroll() then raise exception 'Acesso negado à folha de pagamento.' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Informe o motivo.'; end if;
  select * into r from payroll_records where id = p_id for update;
  if not found then raise exception 'Registro não encontrado.'; end if;
  if r.status = 'cancelado' then raise exception 'Registro já cancelado.'; end if;
  perform fn_sys_on();
  update payroll_records set status = 'cancelado', cancel_reason = p_reason where id = p_id;
  update financial_transactions set status = 'cancelado', cancelled_at = now(), cancel_reason = 'Folha cancelada: ' || p_reason
   where id = r.financial_transaction_id and status <> 'cancelado';
end $$;

create or replace function public.payroll_set_receipt(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not can_payroll() then raise exception 'Acesso negado à folha de pagamento.' using errcode = '42501'; end if;
  update payroll_records set receipt_path = p_path where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Privilégios: funções internas não podem ser chamadas pelo frontend
-- ---------------------------------------------------------------------
revoke execute on function public.fn_stock_move(uuid, numeric, text, numeric, text, uuid, text, boolean, boolean) from public, anon, authenticated;
revoke execute on function public.fn_category_id(text, text, boolean) from public, anon, authenticated;
revoke execute on function public.fn_log(text, uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.fn_sys_on() from public, anon, authenticated;

-- Funções de negócio: apenas usuários autenticados
do $$
declare f text;
begin
  foreach f in array array[
    'stock_manual_move(uuid, text, numeric, numeric, text, boolean)', 'inventory_apply(jsonb, text)',
    'fin_settle(uuid, date, text)', 'fin_cancel(uuid, text)',
    'purchase_confirm(uuid)', 'purchase_cancel(uuid, text, boolean)',
    'sale_create(jsonb, boolean)', 'sale_cancel(uuid, text)', 'sale_return(uuid, jsonb, boolean, text)',
    'production_register(uuid, jsonb, boolean, boolean)', 'production_cancel(uuid, text)',
    'waste_register(jsonb, boolean)', 'waste_reverse(uuid, text)',
    'fair_dispatch(uuid, boolean)', 'fair_sale_register(uuid, jsonb)', 'fair_expense_add(uuid, jsonb)',
    'fair_expense_cancel(uuid, text)', 'fair_close(uuid, jsonb)',
    'payroll_register(jsonb)', 'payroll_pay(uuid, date, text, text)', 'payroll_cancel(uuid, text)',
    'payroll_set_receipt(uuid, text)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
