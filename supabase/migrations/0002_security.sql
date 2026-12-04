-- =====================================================================
-- OTÁVIO GESTÃO — 0002: Segurança, permissões, RLS e auditoria
-- =====================================================================

-- Módulos disponíveis:
-- dashboard, estoque, compras, vendas, producao, desperdicios, feiras,
-- financeiro, notas, funcionarios, relatorios, configuracoes

-- ---------------------------------------------------------------------
-- Funções auxiliares de permissão
-- ---------------------------------------------------------------------
create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'owner' and active)
$$;

create or replace function public.has_module(p_module text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles
     where id = auth.uid() and active
       and (role = 'owner' or p_module = any(modules))
  )
$$;

create or replace function public.has_any_module(variadic p_modules text[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles
     where id = auth.uid() and active
       and (role = 'owner' or modules && p_modules)
  )
$$;

-- Acesso à folha de pagamento / dados salariais (proteção específica)
create or replace function public.can_payroll()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles
     where id = auth.uid() and active
       and (role = 'owner' or (can_view_payroll and 'funcionarios' = any(modules)))
  )
$$;

create or replace function public.can_allow_negative()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profiles
     where id = auth.uid() and active and (role = 'owner' or allow_negative_stock)
  )
$$;

create or replace function public.require_module(p_module text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.has_module(p_module) then
    raise exception 'Acesso negado: você não tem permissão para o módulo "%".', p_module using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Criação automática do perfil. O primeiro usuário vira PROPRIETÁRIO.
-- Os demais entram inativos até o proprietário liberar o acesso.
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_has_owner boolean;
begin
  perform pg_advisory_xact_lock(hashtext('otavio_first_owner'));
  select exists (select 1 from profiles where role = 'owner') into v_has_owner;
  insert into profiles (id, full_name, email, role, active, modules)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.email,
    case when v_has_owner then 'employee' else 'owner' end,
    not v_has_owner,
    case when v_has_owner then '{}'::text[] else array['dashboard','estoque','compras','vendas','producao','desperdicios','feiras','financeiro','notas','funcionarios','relatorios','configuracoes'] end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Proteção do perfil: apenas o proprietário altera papel, módulos e permissões
create or replace function public.trg_profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner() then
    if new.role is distinct from old.role or new.active is distinct from old.active
       or new.modules is distinct from old.modules or new.can_view_payroll is distinct from old.can_view_payroll
       or new.allow_negative_stock is distinct from old.allow_negative_stock or new.email is distinct from old.email then
      raise exception 'Somente o proprietário pode alterar permissões de usuários.' using errcode = '42501';
    end if;
  end if;
  if old.role = 'owner' and (new.role <> 'owner' or not new.active) then
    if not exists (select 1 from profiles where role = 'owner' and active and id <> old.id) then
      raise exception 'Deve existir pelo menos um proprietário ativo no sistema.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.trg_profiles_guard();

-- ---------------------------------------------------------------------
-- Auditoria genérica
-- ---------------------------------------------------------------------
create or replace function public.trg_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_email text;
begin
  -- Atualizações de saldo já ficam registradas em stock_movements (evita duplicidade no log)
  if tg_table_name = 'products' and tg_op = 'UPDATE'
     and coalesce(current_setting('app.stock_op', true), 'off') = 'on' then
    return new;
  end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into audit_logs (table_name, record_id, action, old_data, new_data, user_id, user_email)
  values (
    tg_table_name,
    coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', null),
    tg_op,
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
    auth.uid(),
    v_email
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','product_categories','suppliers','products','purchases','sales','fairs',
                           'fair_expenses','recipes','production_orders','waste_records','financial_categories',
                           'financial_transactions','invoices','employees','payroll_records','inventory_counts']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.trg_audit()',
                   t || '_audit', t);
  end loop;
end $$;

-- Registro manual de operações importantes (usado pelas funções de negócio)
create or replace function public.fn_log(p_table text, p_id uuid, p_action text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into audit_logs (table_name, record_id, action, new_data, user_id, user_email)
  values (p_table, p_id::text, p_action, p_data, auth.uid(), (select email from auth.users where id = auth.uid()));
end $$;

-- ---------------------------------------------------------------------
-- Travas de integridade
-- ---------------------------------------------------------------------
-- updated_at automático
create or replace function public.trg_touch()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['suppliers','purchases','fairs','recipes','invoices','employees']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.trg_touch()', t || '_touch', t);
  end loop;
end $$;

-- Quantidade de estoque só muda por movimentação registrada
create or replace function public.trg_products_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.current_qty < 0 then
      raise exception 'O saldo inicial do produto não pode ser negativo.';
    end if;
    return new;
  end if;
  if new.current_qty is distinct from old.current_qty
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
create trigger products_guard before insert or update on public.products
  for each row execute function public.trg_products_guard();

-- Saldo inicial vira movimentação no histórico
create or replace function public.trg_products_initial()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.current_qty > 0 then
    insert into stock_movements (product_id, movement_type, quantity, unit_cost, balance_after, reference_type, notes, created_by)
    values (new.id, 'saldo_inicial', new.current_qty, new.avg_cost, new.current_qty, 'produto', 'Saldo inicial no cadastro', auth.uid());
  end if;
  return new;
end $$;
create trigger products_initial after insert on public.products
  for each row execute function public.trg_products_initial();

-- Itens de compra só podem ser alterados enquanto a compra é rascunho
create or replace function public.trg_purchase_items_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  if coalesce(current_setting('app.sys_op', true), 'off') = 'on' then return coalesce(new, old); end if;
  select status into v_status from purchases where id = coalesce(new.purchase_id, old.purchase_id);
  if v_status is distinct from 'rascunho' then
    raise exception 'Compra já confirmada ou cancelada: os itens não podem ser alterados.';
  end if;
  return coalesce(new, old);
end $$;
create trigger purchase_items_guard before insert or update or delete on public.purchase_items
  for each row execute function public.trg_purchase_items_guard();

-- Compras confirmadas/canceladas só mudam pelas funções do sistema (exceto observações/anexo)
create or replace function public.trg_purchases_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sys_op', true), 'off') = 'on' then return new; end if;
  if old.status <> 'rascunho' then
    if new.status is distinct from old.status or new.total is distinct from old.total
       or new.freight is distinct from old.freight or new.discount is distinct from old.discount
       or new.supplier_id is distinct from old.supplier_id or new.purchase_date is distinct from old.purchase_date
       or new.is_paid is distinct from old.is_paid or new.payment_method is distinct from old.payment_method then
      raise exception 'Compra já %: apenas observações, nota e anexo podem ser editados. Para corrigir, cancele a compra.', old.status;
    end if;
  elsif new.status <> 'rascunho' then
    raise exception 'Use a função de confirmação para confirmar a compra.';
  end if;
  return new;
end $$;
create trigger purchases_guard before update on public.purchases
  for each row execute function public.trg_purchases_guard();

-- Lançamentos financeiros gerados automaticamente não podem ter valores alterados manualmente
create or replace function public.trg_financial_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sys_op', true), 'off') = 'on' then
    new.updated_at := now(); return new;
  end if;
  if old.status = 'cancelado' then
    raise exception 'Lançamento cancelado não pode ser alterado.';
  end if;
  if new.status = 'cancelado' and old.status <> 'cancelado' then
    raise exception 'Use a função de cancelamento (informando o motivo).';
  end if;
  if old.source_type <> 'manual' and (
       new.amount is distinct from old.amount or new.type is distinct from old.type
    or new.source_type is distinct from old.source_type or new.source_id is distinct from old.source_id
    or new.is_confidential is distinct from old.is_confidential) then
    raise exception 'Lançamento gerado automaticamente pelo módulo de origem: corrija-o no módulo correspondente.';
  end if;
  if new.source_type is distinct from old.source_type or new.source_id is distinct from old.source_id then
    raise exception 'Origem do lançamento não pode ser alterada.';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger financial_guard before update on public.financial_transactions
  for each row execute function public.trg_financial_guard();

-- Lançamentos manuais via frontend sempre entram com origem "manual"
create or replace function public.trg_financial_insert_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sys_op', true), 'off') <> 'on' then
    new.source_type := 'manual';
    new.source_id := null;
    new.is_confidential := false;
    if new.status = 'cancelado' then raise exception 'Não é possível criar um lançamento já cancelado.'; end if;
  end if;
  return new;
end $$;
create trigger financial_insert_guard before insert on public.financial_transactions
  for each row execute function public.trg_financial_insert_guard();

-- Notas fiscais de saída: status fiscais só podem vir do provedor (Edge Function com service_role)
create or replace function public.trg_invoices_guard()
returns trigger language plpgsql as $$
declare v_role text := coalesce(auth.role(), current_user);
begin
  if v_role = 'service_role' or current_user in ('postgres','supabase_admin') and auth.uid() is null then
    return new;
  end if;
  if new.direction = 'saida' then
    if new.status in ('enviada','autorizada','rejeitada')
       and (tg_op = 'INSERT' or new.status is distinct from old.status) then
      raise exception 'O status "%" de uma nota de saída só pode ser definido pelo provedor fiscal autorizado.', new.status;
    end if;
    if tg_op = 'UPDATE' and (new.provider_response is distinct from old.provider_response
       or new.authorized_at is distinct from old.authorized_at or new.provider_ref is distinct from old.provider_ref) then
      raise exception 'Dados de retorno do provedor fiscal não podem ser alterados manualmente.';
    end if;
    if tg_op = 'UPDATE' and old.status = 'autorizada' and new.status <> 'autorizada' then
      raise exception 'Nota autorizada só pode ser cancelada junto ao provedor fiscal.';
    end if;
  else
    if new.status not in ('cadastrada','cancelada') then
      raise exception 'Notas de entrada (compras) podem estar apenas "cadastrada" ou "cancelada".';
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.provider_response := null; new.authorized_at := null;
  end if;
  return new;
end $$;
create trigger invoices_guard before insert or update on public.invoices
  for each row execute function public.trg_invoices_guard();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.profiles               enable row level security;
alter table public.product_categories     enable row level security;
alter table public.suppliers              enable row level security;
alter table public.products               enable row level security;
alter table public.inventory_counts       enable row level security;
alter table public.stock_movements        enable row level security;
alter table public.financial_categories   enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.purchases              enable row level security;
alter table public.purchase_items         enable row level security;
alter table public.fairs                  enable row level security;
alter table public.fair_products          enable row level security;
alter table public.sales                  enable row level security;
alter table public.sale_items             enable row level security;
alter table public.fair_sales             enable row level security;
alter table public.fair_expenses          enable row level security;
alter table public.recipes                enable row level security;
alter table public.recipe_items           enable row level security;
alter table public.production_orders      enable row level security;
alter table public.production_items       enable row level security;
alter table public.waste_records          enable row level security;
alter table public.invoices               enable row level security;
alter table public.employees              enable row level security;
alter table public.payroll_records        enable row level security;
alter table public.audit_logs             enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_owner());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_owner()) with check (id = auth.uid() or public.is_owner());

-- categorias de produto
create policy pc_select on public.product_categories for select to authenticated
  using (public.has_any_module('estoque','compras','vendas','producao','desperdicios','feiras','relatorios','dashboard','configuracoes'));
create policy pc_write on public.product_categories for insert to authenticated with check (public.has_any_module('estoque','configuracoes'));
create policy pc_update on public.product_categories for update to authenticated using (public.has_any_module('estoque','configuracoes'));
create policy pc_delete on public.product_categories for delete to authenticated using (public.has_any_module('estoque','configuracoes'));

-- fornecedores
create policy sup_select on public.suppliers for select to authenticated
  using (public.has_any_module('compras','estoque','notas','financeiro','relatorios'));
create policy sup_insert on public.suppliers for insert to authenticated with check (public.has_any_module('compras','estoque'));
create policy sup_update on public.suppliers for update to authenticated using (public.has_any_module('compras','estoque'));

-- produtos (sem DELETE: inative o produto para preservar o histórico)
create policy prod_select on public.products for select to authenticated
  using (public.has_any_module('estoque','compras','vendas','producao','desperdicios','feiras','notas','relatorios','dashboard'));
create policy prod_insert on public.products for insert to authenticated with check (public.has_module('estoque'));
create policy prod_update on public.products for update to authenticated using (public.has_module('estoque'));

-- inventário e movimentações: somente leitura pelo frontend (escrita via funções)
create policy inv_select on public.inventory_counts for select to authenticated using (public.has_module('estoque'));
create policy sm_select on public.stock_movements for select to authenticated
  using (public.has_any_module('estoque','relatorios'));

-- financeiro
create policy fc_select on public.financial_categories for select to authenticated
  using (public.has_any_module('financeiro','relatorios','configuracoes','compras','vendas','feiras'));
create policy fc_insert on public.financial_categories for insert to authenticated with check (public.has_any_module('financeiro','configuracoes'));
create policy fc_update on public.financial_categories for update to authenticated
  using (public.has_any_module('financeiro','configuracoes') and not is_system);

create policy ft_select on public.financial_transactions for select to authenticated
  using ((public.has_any_module('financeiro','relatorios')) and (not is_confidential or public.can_payroll()));
create policy ft_insert on public.financial_transactions for insert to authenticated
  with check (public.has_module('financeiro'));
create policy ft_update on public.financial_transactions for update to authenticated
  using (public.has_module('financeiro') and (not is_confidential or public.can_payroll()));
-- Sem DELETE: registros financeiros nunca são excluídos (use cancelamento).

-- compras
create policy pur_select on public.purchases for select to authenticated using (public.has_any_module('compras','relatorios','notas'));
create policy pur_insert on public.purchases for insert to authenticated with check (public.has_module('compras') and status = 'rascunho');
create policy pur_update on public.purchases for update to authenticated using (public.has_module('compras'));
create policy pur_delete on public.purchases for delete to authenticated using (public.has_module('compras') and status = 'rascunho');

create policy pi_select on public.purchase_items for select to authenticated using (public.has_any_module('compras','relatorios','notas'));
create policy pi_insert on public.purchase_items for insert to authenticated with check (public.has_module('compras'));
create policy pi_update on public.purchase_items for update to authenticated using (public.has_module('compras'));
create policy pi_delete on public.purchase_items for delete to authenticated using (public.has_module('compras'));

-- feiras
create policy fair_select on public.fairs for select to authenticated using (public.has_any_module('feiras','relatorios','dashboard','vendas'));
create policy fair_insert on public.fairs for insert to authenticated with check (public.has_module('feiras') and status in ('planejada'));
create policy fair_update on public.fairs for update to authenticated using (public.has_module('feiras') and status not in ('encerrada'));

create policy fp_select on public.fair_products for select to authenticated using (public.has_any_module('feiras','relatorios'));
create policy fp_insert on public.fair_products for insert to authenticated
  with check (public.has_module('feiras') and dispatched_qty = 0 and qty_returned = 0 and qty_lost = 0 and qty_damaged = 0
              and exists (select 1 from public.fairs f where f.id = fair_id and f.status in ('planejada','em_andamento')));
create policy fp_update on public.fair_products for update to authenticated
  using (public.has_module('feiras') and exists (select 1 from public.fairs f where f.id = fair_id and f.status in ('planejada','em_andamento')));
create policy fp_delete on public.fair_products for delete to authenticated
  using (public.has_module('feiras') and dispatched_qty = 0);

create policy fs_select on public.fair_sales for select to authenticated using (public.has_any_module('feiras','relatorios'));
create policy fe_select on public.fair_expenses for select to authenticated using (public.has_any_module('feiras','relatorios'));

-- Trava de colunas controladas pelo sistema em fair_products
create or replace function public.trg_fair_products_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sys_op', true), 'off') = 'on' then return new; end if;
  if new.dispatched_qty is distinct from old.dispatched_qty or new.unit_cost is distinct from old.unit_cost
     or new.qty_returned is distinct from old.qty_returned or new.qty_lost is distinct from old.qty_lost
     or new.qty_damaged is distinct from old.qty_damaged or new.product_id is distinct from old.product_id
     or new.fair_id is distinct from old.fair_id then
    raise exception 'Esses campos são controlados pelo sistema (saída e fechamento da feira).';
  end if;
  return new;
end $$;
create trigger fair_products_guard before update on public.fair_products
  for each row execute function public.trg_fair_products_guard();

create or replace function public.trg_fairs_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sys_op', true), 'off') = 'on' then return new; end if;
  if new.status is distinct from old.status and not (old.status = 'planejada' and new.status = 'cancelada'
       and not exists (select 1 from fair_products where fair_id = old.id and dispatched_qty > 0)) then
    raise exception 'O status da feira é controlado pelas ações de saída e fechamento.';
  end if;
  if new.closing_summary is distinct from old.closing_summary or new.closed_at is distinct from old.closed_at then
    raise exception 'Dados de fechamento são gerados automaticamente.';
  end if;
  return new;
end $$;
create trigger fairs_guard before update on public.fairs
  for each row execute function public.trg_fairs_guard();

-- vendas (escrita somente por funções)
create policy sales_select on public.sales for select to authenticated using (public.has_any_module('vendas','relatorios','feiras'));
create policy sales_update on public.sales for update to authenticated using (public.has_module('vendas'));
create policy si_select on public.sale_items for select to authenticated using (public.has_any_module('vendas','relatorios','feiras'));

create or replace function public.trg_sales_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sys_op', true), 'off') = 'on' then return new; end if;
  if (to_jsonb(new) - 'notes' - 'customer_name' - 'customer_phone' - 'delivery_date')
     is distinct from (to_jsonb(old) - 'notes' - 'customer_name' - 'customer_phone' - 'delivery_date') then
    raise exception 'Somente observações e dados do cliente podem ser editados. Para corrigir valores, cancele ou registre devolução.';
  end if;
  return new;
end $$;
create trigger sales_guard before update on public.sales
  for each row execute function public.trg_sales_guard();

-- fichas técnicas
create policy rec_select on public.recipes for select to authenticated using (public.has_any_module('producao','relatorios'));
create policy rec_insert on public.recipes for insert to authenticated with check (public.has_module('producao'));
create policy rec_update on public.recipes for update to authenticated using (public.has_module('producao'));
create policy ri_select on public.recipe_items for select to authenticated using (public.has_any_module('producao','relatorios'));
create policy ri_insert on public.recipe_items for insert to authenticated with check (public.has_module('producao'));
create policy ri_update on public.recipe_items for update to authenticated using (public.has_module('producao'));
create policy ri_delete on public.recipe_items for delete to authenticated using (public.has_module('producao'));

-- produção
create policy po_select on public.production_orders for select to authenticated using (public.has_any_module('producao','relatorios','dashboard'));
create policy po_insert on public.production_orders for insert to authenticated with check (public.has_module('producao') and status = 'planejado');
create policy po_update on public.production_orders for update to authenticated using (public.has_module('producao') and status in ('planejado','em_producao'));
create policy pit_select on public.production_items for select to authenticated using (public.has_any_module('producao','relatorios','dashboard'));
create policy pit_insert on public.production_items for insert to authenticated
  with check (public.has_module('producao') and produced_qty = 0
              and exists (select 1 from public.production_orders o where o.id = order_id and o.status in ('planejado','em_producao')));
create policy pit_update on public.production_items for update to authenticated
  using (public.has_module('producao') and exists (select 1 from public.production_orders o where o.id = order_id and o.status in ('planejado','em_producao')));
create policy pit_delete on public.production_items for delete to authenticated
  using (public.has_module('producao') and produced_qty = 0
         and exists (select 1 from public.production_orders o where o.id = order_id and o.status in ('planejado','em_producao')));

create or replace function public.trg_production_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.sys_op', true), 'off') = 'on' then return coalesce(new, old); end if;
  if tg_table_name = 'production_items' then
    if new.produced_qty is distinct from old.produced_qty or new.unit_cost is distinct from old.unit_cost
       or new.total_cost is distinct from old.total_cost then
      raise exception 'Quantidade produzida e custos são registrados pela ação "Registrar produção".';
    end if;
  else
    if new.status is distinct from old.status and not (old.status = 'planejado' and new.status = 'em_producao') then
      raise exception 'Use as ações do sistema para concluir ou cancelar a produção.';
    end if;
  end if;
  return new;
end $$;
create trigger production_items_guard before update on public.production_items
  for each row execute function public.trg_production_guard();
create trigger production_orders_guard before update on public.production_orders
  for each row execute function public.trg_production_guard();

-- desperdícios (escrita via função)
create policy waste_select on public.waste_records for select to authenticated using (public.has_any_module('desperdicios','relatorios','dashboard','feiras'));

-- notas fiscais
create policy invoices_select on public.invoices for select to authenticated using (public.has_any_module('notas','relatorios'));
create policy invoices_insert on public.invoices for insert to authenticated with check (public.has_module('notas'));
create policy invoices_update on public.invoices for update to authenticated using (public.has_module('notas'));

-- funcionários e folha (proteção específica)
create policy emp_select on public.employees for select to authenticated using (public.can_payroll());
create policy emp_insert on public.employees for insert to authenticated with check (public.can_payroll());
create policy emp_update on public.employees for update to authenticated using (public.can_payroll());
create policy pay_select on public.payroll_records for select to authenticated using (public.can_payroll());

-- auditoria: somente proprietário
create policy audit_select on public.audit_logs for select to authenticated using (public.is_owner());

-- Nenhum acesso anônimo
revoke all on all tables in schema public from anon;
