-- =====================================================================
-- OTÁVIO GESTÃO — 0004: Visões, relatórios e indicadores
-- Todas as funções são SECURITY INVOKER: respeitam o RLS do usuário.
--
-- Conceitos financeiros (evitam dupla contagem):
--   Faturamento        = vendas não canceladas − devoluções (competência: data da venda)
--   CMV                = custo dos produtos vendidos (custo médio no momento da venda)
--   Perdas             = valor de custo dos desperdícios
--   Despesas operac.   = despesas lançadas, EXCETO compras de estoque (entram via CMV)
--                        e reembolsos de devolução (já abatidos do faturamento)
--   Lucro líquido est. = Faturamento − CMV − Perdas − Despesas operac. + Outras receitas
--   Saldo disponível   = tudo que foi efetivamente recebido − tudo que foi pago
-- =====================================================================

create or replace view public.v_recipe_costs with (security_invoker = true) as
select r.id as recipe_id, r.name, r.product_id, r.yield_qty,
       round(coalesce(sum(ri.quantity * p.avg_cost), 0), 4) as total_cost,
       round(coalesce(sum(ri.quantity * p.avg_cost), 0) / r.yield_qty, 4) as unit_cost,
       count(ri.id) as ingredients
  from public.recipes r
  left join public.recipe_items ri on ri.recipe_id = r.id
  left join public.products p on p.id = ri.ingredient_id
 group by r.id;

create or replace view public.v_fair_results with (security_invoker = true) as
select f.id as fair_id, f.name, f.location, f.fair_date, f.status, f.responsible, f.expected_expenses,
       coalesce(fp.sent, 0)       as total_sent,
       coalesce(fs.sold, 0)       as total_sold,
       coalesce(fp.returned, 0)   as total_returned,
       coalesce(fp.lost, 0)       as total_lost,
       coalesce(fs.revenue, 0)    as revenue,
       coalesce(fe.expenses, 0)   as expenses,
       round(coalesce(fs.cmv, 0), 2)       as cmv,
       round(coalesce(fp.loss_cost, 0), 2) as loss_cost,
       round(coalesce(fs.revenue, 0) - coalesce(fs.cmv, 0) - coalesce(fe.expenses, 0) - coalesce(fp.loss_cost, 0), 2) as profit,
       case when coalesce(fs.revenue, 0) > 0
            then round((coalesce(fs.revenue, 0) - coalesce(fs.cmv, 0) - coalesce(fe.expenses, 0) - coalesce(fp.loss_cost, 0))
                       / fs.revenue * 100, 2) end as margin
  from public.fairs f
  left join lateral (
    select sum(dispatched_qty) as sent, sum(qty_returned) as returned, sum(qty_lost + qty_damaged) as lost,
           sum((qty_lost + qty_damaged) * unit_cost) as loss_cost
      from public.fair_products where fair_id = f.id) fp on true
  left join lateral (
    select sum(s.quantity) as sold, sum(s.total) as revenue, sum(s.quantity * x.unit_cost) as cmv
      from public.fair_sales s
      join public.fair_products x on x.fair_id = s.fair_id and x.product_id = s.product_id
     where s.fair_id = f.id and not s.cancelled) fs on true
  left join lateral (
    select sum(amount) as expenses from public.fair_expenses where fair_id = f.id and status = 'ativa') fe on true;

-- ---------------------------------------------------------------------
-- Vendas
-- ---------------------------------------------------------------------
create or replace function public.rpt_sales_by_product(p_start date, p_end date)
returns table(product_id uuid, product_name text, unit text, quantity numeric, revenue numeric, cmv numeric,
              profit numeric, margin numeric)
language sql stable security invoker set search_path = public as $$
  with base as (
    select p.id, p.name, p.unit,
           sum(si.quantity - si.returned_qty) as qty,
           sum(si.total * (si.quantity - si.returned_qty) / si.quantity
               * case when s.subtotal > 0 then s.total / s.subtotal else 0 end) as rev,
           sum(si.unit_cost * (si.quantity - si.returned_qty)) as cost
      from sale_items si
      join sales s on s.id = si.sale_id
      join products p on p.id = si.product_id
     where s.status <> 'cancelada'
       and (s.sale_date at time zone 'America/Sao_Paulo')::date between p_start and p_end
     group by p.id, p.name, p.unit)
  select id, name, unit, round(qty, 3), round(rev, 2), round(cost, 2), round(rev - cost, 2),
         case when rev > 0 then round((rev - cost) / rev * 100, 2) end
    from base
   where qty > 0
   order by rev desc
$$;

create or replace function public.rpt_sales_by_origin(p_start date, p_end date)
returns table(origin text, sales_count bigint, revenue numeric)
language sql stable security invoker set search_path = public as $$
  select origin, count(*), round(sum(total - returned_amount), 2)
    from sales
   where status <> 'cancelada'
     and (sale_date at time zone 'America/Sao_Paulo')::date between p_start and p_end
   group by origin order by 3 desc
$$;

create or replace function public.rpt_daily(p_start date, p_end date)
returns table(day date, sales_count bigint, revenue numeric, expenses numeric, received numeric, paid numeric)
language sql stable security invoker set search_path = public as $$
  with d as (select generate_series(p_start, p_end, interval '1 day')::date as day),
  s as (select (sale_date at time zone 'America/Sao_Paulo')::date as day, count(*) c, sum(total - returned_amount) v
          from sales where status <> 'cancelada'
           and (sale_date at time zone 'America/Sao_Paulo')::date between p_start and p_end group by 1),
  e as (select competence_date as day, sum(amount) v from financial_transactions
         where type = 'despesa' and status <> 'cancelado' and competence_date between p_start and p_end group by 1),
  r as (select paid_at as day, sum(case when type = 'receita' then amount else 0 end) i,
               sum(case when type = 'despesa' then amount else 0 end) o
          from financial_transactions where status = 'pago' and paid_at between p_start and p_end group by 1)
  select d.day, coalesce(s.c, 0), round(coalesce(s.v, 0), 2), round(coalesce(e.v, 0), 2),
         round(coalesce(r.i, 0), 2), round(coalesce(r.o, 0), 2)
    from d left join s on s.day = d.day left join e on e.day = d.day left join r on r.day = d.day
   order by d.day
$$;

-- ---------------------------------------------------------------------
-- Resultado mensal (DRE simplificada)
-- ---------------------------------------------------------------------
create or replace function public.rpt_monthly(p_start date, p_end date)
returns table(month date, revenue numeric, cmv numeric, gross_profit numeric, waste numeric, opex numeric,
              other_income numeric, net_profit numeric, purchases numeric, received numeric, paid numeric)
language sql stable security invoker set search_path = public as $$
  with m as (select generate_series(date_trunc('month', p_start), date_trunc('month', p_end), interval '1 month')::date as month),
  s as (select date_trunc('month', (s.sale_date at time zone 'America/Sao_Paulo'))::date as month,
               sum(s.total - s.returned_amount) as rev
          from sales s where s.status <> 'cancelada'
           and (s.sale_date at time zone 'America/Sao_Paulo')::date between p_start and p_end group by 1),
  c as (select date_trunc('month', (s.sale_date at time zone 'America/Sao_Paulo'))::date as month,
               sum(si.unit_cost * (si.quantity - si.returned_qty)) as cost
          from sale_items si join sales s on s.id = si.sale_id where s.status <> 'cancelada'
           and (s.sale_date at time zone 'America/Sao_Paulo')::date between p_start and p_end group by 1),
  w as (select date_trunc('month', waste_date)::date as month, sum(estimated_loss) as loss
          from waste_records where status = 'ativo' and waste_date between p_start and p_end group by 1),
  f as (select date_trunc('month', t.competence_date)::date as month,
               sum(case when t.type = 'despesa' and t.source_type not in ('compra','devolucao') and c.in_result then t.amount else 0 end) as opex,
               sum(case when t.type = 'receita' and t.source_type = 'manual' and c.in_result then t.amount else 0 end) as oth,
               sum(case when t.type = 'despesa' and t.source_type = 'compra' then t.amount else 0 end) as purch
          from financial_transactions t join financial_categories c on c.id = t.category_id
         where t.status <> 'cancelado' and t.competence_date between p_start and p_end group by 1),
  cash as (select date_trunc('month', paid_at)::date as month,
                  sum(case when type = 'receita' then amount else 0 end) as i,
                  sum(case when type = 'despesa' then amount else 0 end) as o
             from financial_transactions where status = 'pago' and paid_at between p_start and p_end group by 1)
  select m.month,
         round(coalesce(s.rev, 0), 2), round(coalesce(c.cost, 0), 2),
         round(coalesce(s.rev, 0) - coalesce(c.cost, 0), 2),
         round(coalesce(w.loss, 0), 2), round(coalesce(f.opex, 0), 2), round(coalesce(f.oth, 0), 2),
         round(coalesce(s.rev, 0) - coalesce(c.cost, 0) - coalesce(w.loss, 0) - coalesce(f.opex, 0) + coalesce(f.oth, 0), 2),
         round(coalesce(f.purch, 0), 2), round(coalesce(cash.i, 0), 2), round(coalesce(cash.o, 0), 2)
    from m left join s on s.month = m.month left join c on c.month = m.month left join w on w.month = m.month
           left join f on f.month = m.month left join cash on cash.month = m.month
   order by m.month
$$;

create or replace function public.rpt_revenue_comparison(p_year int)
returns table(month int, current_year numeric, previous_year numeric, variation numeric)
language sql stable security invoker set search_path = public as $$
  with m as (select generate_series(1, 12) as month),
  s as (select extract(year from (sale_date at time zone 'America/Sao_Paulo'))::int as y,
               extract(month from (sale_date at time zone 'America/Sao_Paulo'))::int as mo,
               sum(total - returned_amount) as v
          from sales where status <> 'cancelada'
           and extract(year from (sale_date at time zone 'America/Sao_Paulo'))::int in (p_year, p_year - 1)
         group by 1, 2)
  select m.month, round(coalesce(a.v, 0), 2), round(coalesce(b.v, 0), 2),
         case when coalesce(b.v, 0) > 0 then round((coalesce(a.v, 0) - b.v) / b.v * 100, 2) end
    from m left join s a on a.mo = m.month and a.y = p_year
           left join s b on b.mo = m.month and b.y = p_year - 1
   order by m.month
$$;

-- ---------------------------------------------------------------------
-- Financeiro
-- ---------------------------------------------------------------------
create or replace function public.rpt_expenses_by_category(p_start date, p_end date)
returns table(category text, operational boolean, total numeric, entries bigint)
language sql stable security invoker set search_path = public as $$
  select c.name, bool_and(t.source_type not in ('compra','devolucao') and c.in_result),
         round(sum(t.amount), 2), count(*)
    from financial_transactions t join financial_categories c on c.id = t.category_id
   where t.type = 'despesa' and t.status <> 'cancelado' and t.competence_date between p_start and p_end
   group by c.name order by 3 desc
$$;

create or replace function public.rpt_cash_flow(p_start date, p_end date)
returns table(day date, inflow numeric, outflow numeric, net numeric, balance numeric)
language sql stable security invoker set search_path = public as $$
  with opening as (
    select coalesce(sum(case when type = 'receita' then amount else -amount end), 0) as v
      from financial_transactions where status = 'pago' and paid_at < p_start),
  d as (select generate_series(p_start, p_end, interval '1 day')::date as day),
  t as (select paid_at as day, sum(case when type = 'receita' then amount else 0 end) as i,
               sum(case when type = 'despesa' then amount else 0 end) as o
          from financial_transactions where status = 'pago' and paid_at between p_start and p_end group by 1)
  select d.day, round(coalesce(t.i, 0), 2), round(coalesce(t.o, 0), 2), round(coalesce(t.i, 0) - coalesce(t.o, 0), 2),
         round((select v from opening) + sum(coalesce(t.i, 0) - coalesce(t.o, 0)) over (order by d.day), 2)
    from d left join t on t.day = d.day
   order by d.day
$$;

-- ---------------------------------------------------------------------
-- Compras, produção, desperdício, folha
-- ---------------------------------------------------------------------
create or replace function public.rpt_purchases_by_supplier(p_start date, p_end date)
returns table(supplier_id uuid, supplier_name text, purchases bigint, total numeric, last_purchase date)
language sql stable security invoker set search_path = public as $$
  select s.id, coalesce(s.name, 'Sem fornecedor'), count(*), round(sum(p.total), 2), max(p.purchase_date)
    from purchases p left join suppliers s on s.id = p.supplier_id
   where p.status = 'confirmada' and p.purchase_date between p_start and p_end
   group by s.id, s.name order by 4 desc
$$;

create or replace function public.rpt_production(p_start date, p_end date)
returns table(product_id uuid, product_name text, unit text, orders bigint, planned numeric, produced numeric,
              total_cost numeric, avg_unit_cost numeric)
language sql stable security invoker set search_path = public as $$
  select p.id, p.name, p.unit, count(distinct o.id), round(sum(pi.planned_qty), 3), round(sum(pi.produced_qty), 3),
         round(sum(pi.total_cost), 2),
         case when sum(pi.produced_qty) > 0 then round(sum(pi.total_cost) / sum(pi.produced_qty), 4) end
    from production_items pi
    join production_orders o on o.id = pi.order_id
    join products p on p.id = pi.product_id
   where o.status <> 'cancelado' and o.production_date between p_start and p_end
   group by p.id, p.name, p.unit order by 6 desc
$$;

create or replace function public.rpt_waste(p_start date, p_end date)
returns table(product_id uuid, product_name text, unit text, reason text, records bigint, quantity numeric, loss numeric)
language sql stable security invoker set search_path = public as $$
  select p.id, p.name, w.unit, w.reason, count(*), round(sum(w.quantity), 3), round(sum(w.estimated_loss), 2)
    from waste_records w join products p on p.id = w.product_id
   where w.status = 'ativo' and w.waste_date between p_start and p_end
   group by p.id, p.name, w.unit, w.reason order by 7 desc
$$;

create or replace function public.rpt_payroll(p_start date, p_end date)
returns table(employee_id uuid, employee_name text, role_title text, gross numeric, discounts numeric, net numeric,
              paid numeric, pending numeric)
language sql stable security invoker set search_path = public as $$
  select e.id, e.name, e.role_title,
         round(sum(case when r.type <> 'desconto' then r.amount else 0 end), 2),
         round(sum(case when r.type = 'desconto' then r.amount else 0 end), 2),
         round(sum(case when r.type <> 'desconto' then r.amount else -r.amount end), 2),
         round(sum(case when r.type <> 'desconto' and r.status = 'pago' then r.amount else 0 end), 2),
         round(sum(case when r.type <> 'desconto' and r.status = 'pendente' then r.amount else 0 end), 2)
    from payroll_records r join employees e on e.id = r.employee_id
   where r.status <> 'cancelado' and r.reference_month between date_trunc('month', p_start)::date and p_end
   group by e.id, e.name, e.role_title order by 2
$$;

-- ---------------------------------------------------------------------
-- Painel principal
-- ---------------------------------------------------------------------
create or replace function public.dashboard(p_start date, p_end date)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare
  v_today date := sp_today();
  v_rev numeric; v_sales bigint; v_cmv numeric; v_opex numeric; v_exp_all numeric; v_other numeric;
  v_waste numeric; v_waste_cnt bigint; v_balance numeric; v_stock numeric; v_purch_cnt bigint; v_purch numeric;
  v_received numeric; v_paid numeric;
  v_pay_overdue numeric; v_pay_overdue_cnt bigint; v_pay_soon numeric; v_pay_soon_cnt bigint;
  v_rec_pending numeric; v_rec_pending_cnt bigint; v_rec_overdue numeric;
begin
  select coalesce(sum(total - returned_amount), 0), count(*) into v_rev, v_sales
    from sales where status <> 'cancelada' and (sale_date at time zone 'America/Sao_Paulo')::date between p_start and p_end;

  select coalesce(sum(si.unit_cost * (si.quantity - si.returned_qty)), 0) into v_cmv
    from sale_items si join sales s on s.id = si.sale_id
   where s.status <> 'cancelada' and (s.sale_date at time zone 'America/Sao_Paulo')::date between p_start and p_end;

  select coalesce(sum(case when t.type = 'despesa' and t.source_type not in ('compra','devolucao') and c.in_result then t.amount end), 0),
         coalesce(sum(case when t.type = 'despesa' then t.amount end), 0),
         coalesce(sum(case when t.type = 'receita' and t.source_type = 'manual' and c.in_result then t.amount end), 0)
    into v_opex, v_exp_all, v_other
    from financial_transactions t join financial_categories c on c.id = t.category_id
   where t.status <> 'cancelado' and t.competence_date between p_start and p_end;

  select coalesce(sum(case when type = 'receita' then amount end), 0), coalesce(sum(case when type = 'despesa' then amount end), 0)
    into v_received, v_paid
    from financial_transactions where status = 'pago' and paid_at between p_start and p_end;

  select coalesce(sum(estimated_loss), 0), count(*) into v_waste, v_waste_cnt
    from waste_records where status = 'ativo' and waste_date between p_start and p_end;

  select coalesce(sum(case when type = 'receita' then amount else -amount end), 0) into v_balance
    from financial_transactions where status = 'pago';

  select coalesce(sum(current_qty * avg_cost), 0) into v_stock from products where active and current_qty > 0;

  select count(*), coalesce(sum(total), 0) into v_purch_cnt, v_purch
    from purchases where status = 'confirmada' and purchase_date between p_start and p_end;

  select coalesce(sum(amount) filter (where due_date < v_today), 0), count(*) filter (where due_date < v_today),
         coalesce(sum(amount) filter (where due_date between v_today and v_today + 7), 0),
         count(*) filter (where due_date between v_today and v_today + 7)
    into v_pay_overdue, v_pay_overdue_cnt, v_pay_soon, v_pay_soon_cnt
    from financial_transactions where type = 'despesa' and status = 'pendente';

  select coalesce(sum(amount), 0), count(*), coalesce(sum(amount) filter (where due_date < v_today), 0)
    into v_rec_pending, v_rec_pending_cnt, v_rec_overdue
    from financial_transactions where type = 'receita' and status = 'pendente';

  return jsonb_build_object(
    'revenue', round(v_rev, 2), 'sales_count', v_sales, 'cmv', round(v_cmv, 2),
    'opex', round(v_opex, 2), 'expenses_total', round(v_exp_all, 2), 'other_income', round(v_other, 2),
    'waste_loss', round(v_waste, 2), 'waste_count', v_waste_cnt,
    'net_profit', round(v_rev - v_cmv - v_waste - v_opex + v_other, 2),
    'received', round(v_received, 2), 'paid', round(v_paid, 2),
    'balance', round(v_balance, 2), 'stock_value', round(v_stock, 2),
    'purchases_count', v_purch_cnt, 'purchases_total', round(v_purch, 2),
    'payables_overdue', round(v_pay_overdue, 2), 'payables_overdue_count', v_pay_overdue_cnt,
    'payables_soon', round(v_pay_soon, 2), 'payables_soon_count', v_pay_soon_cnt,
    'receivables_pending', round(v_rec_pending, 2), 'receivables_pending_count', v_rec_pending_cnt,
    'receivables_overdue', round(v_rec_overdue, 2),
    'top_products', coalesce((select jsonb_agg(to_jsonb(t)) from (select * from rpt_sales_by_product(p_start, p_end) limit 6) t), '[]'::jsonb),
    'low_stock', coalesce((select jsonb_agg(to_jsonb(t)) from (
        select id, name, unit, kind, current_qty, min_qty from products
         where active and min_qty > 0 and current_qty <= min_qty
         order by current_qty / nullif(min_qty, 0) limit 12) t), '[]'::jsonb),
    'low_stock_count', (select count(*) from products where active and min_qty > 0 and current_qty <= min_qty),
    'expiring', coalesce((select jsonb_agg(to_jsonb(t)) from (
        select id, name, unit, current_qty, expiry_date from products
         where active and current_qty > 0 and expiry_date is not null and expiry_date <= v_today + 7
         order by expiry_date limit 12) t), '[]'::jsonb),
    'production_today', coalesce((select jsonb_agg(to_jsonb(t)) from (
        select p.name, p.unit, sum(pi.planned_qty) as planned, sum(pi.produced_qty) as produced,
               max(o.status) as status
          from production_items pi join production_orders o on o.id = pi.order_id join products p on p.id = pi.product_id
         where o.production_date = v_today and o.status <> 'cancelado'
         group by p.name, p.unit order by p.name) t), '[]'::jsonb),
    'last_fairs', coalesce((select jsonb_agg(to_jsonb(t)) from (
        select fair_id, name, fair_date, revenue, expenses, profit, margin from v_fair_results
         where status = 'encerrada' order by fair_date desc limit 5) t), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(to_jsonb(t)) from rpt_daily(p_start, p_end) t), '[]'::jsonb)
  );
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'rpt_sales_by_product(date, date)', 'rpt_sales_by_origin(date, date)', 'rpt_daily(date, date)',
    'rpt_monthly(date, date)', 'rpt_revenue_comparison(int)', 'rpt_expenses_by_category(date, date)',
    'rpt_cash_flow(date, date)', 'rpt_purchases_by_supplier(date, date)', 'rpt_production(date, date)',
    'rpt_waste(date, date)', 'rpt_payroll(date, date)', 'dashboard(date, date)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
