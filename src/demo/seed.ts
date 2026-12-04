import type { PGlite } from '@electric-sql/pglite';

/**
 * Dados FICTÍCIOS da demonstração (cerca de 70 dias de operação de uma doceria), gerados
 * pelas próprias funções de negócio do sistema — estoque, custos e financeiro ficam coerentes.
 */
const SEED_SQL = `
do $seed$
declare
  today date := public.sp_today();
  start date := public.sp_today() - 70;
  now_h int := extract(hour from (now() at time zone 'America/Sao_Paulo'))::int;
  d date; i int; j int; k int; n int; h int; qtt int;
  sup1 uuid; sup2 uuid; sup3 uuid;
  cat_choc uuid; cat_lat uuid; cat_sec uuid; cat_emb uuid; cat_brig uuid; cat_conf uuid;
  p_lc uuid; p_cl uuid; p_choc uuid; p_cacau uuid; p_mant uuid; p_acucar uuid; p_farinha uuid; p_ovos uuid;
  p_gran uuid; p_coco uuid; p_forminha uuid; p_pote uuid; p_caixa uuid;
  f_brig uuid; f_beij uuid; f_gour uuid; f_pote uuid; f_brow uuid; f_truf uuid;
  r_brig uuid; r_beij uuid; r_gour uuid; r_pote uuid; r_brow uuid; r_truf uuid;
  finished uuid[]; prices numeric[]; recipes uuid[]; batch numeric[]; target numeric[]; cur numeric;
  pur uuid; ord uuid; fair uuid; fr record; e1 uuid; e2 uuid; e3 uuid;
  items jsonb; v_origin text; pay text; paid boolean; ts timestamptz; sold int; m date; fin_cat uuid;
  rnd float;
begin
  perform setseed(0.4242);

  -- ---------------- cadastros
  insert into product_categories (name) values ('Chocolates') returning id into cat_choc;
  insert into product_categories (name) values ('Laticínios') returning id into cat_lat;
  insert into product_categories (name) values ('Secos e confeitaria') returning id into cat_sec;
  insert into product_categories (name) values ('Embalagens') returning id into cat_emb;
  insert into product_categories (name) values ('Brigadeiros e docinhos') returning id into cat_brig;
  insert into product_categories (name) values ('Bolos e sobremesas') returning id into cat_conf;

  insert into suppliers (name, trade_name, document, phone, contact_name) values
    ('Doce Sabor Distribuidora Ltda (fictício)', 'Doce Sabor', '11222333000181', '(11) 4000-1001', 'Marcos') returning id into sup1;
  insert into suppliers (name, trade_name, document, phone, contact_name) values
    ('Laticínios Serra Verde (fictício)', 'Serra Verde', '22333444000192', '(11) 4000-2002', 'Juliana') returning id into sup2;
  insert into suppliers (name, trade_name, document, phone, contact_name) values
    ('Arte & Festa Embalagens (fictício)', 'Arte & Festa', '33444555000103', '(11) 4000-3003', 'Renata') returning id into sup3;

  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Leite condensado 395g', 'ingrediente', cat_lat, 'un', 12, sup2, 'Despensa A') returning id into p_lc;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Creme de leite 200g', 'ingrediente', cat_lat, 'un', 10, sup2, 'Despensa A') returning id into p_cl;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Chocolate nobre 50% cacau', 'ingrediente', cat_choc, 'kg', 2, sup1, 'Despensa B') returning id into p_choc;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Cacau em pó 100%', 'ingrediente', cat_choc, 'kg', 0.5, sup1, 'Despensa B') returning id into p_cacau;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location, expiry_date) values
    ('Manteiga sem sal', 'ingrediente', cat_lat, 'kg', 1, sup2, 'Geladeira 1', public.sp_today() + 5) returning id into p_mant;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Açúcar refinado', 'ingrediente', cat_sec, 'kg', 2, sup1, 'Despensa C') returning id into p_acucar;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Farinha de trigo', 'ingrediente', cat_sec, 'kg', 2, sup1, 'Despensa C') returning id into p_farinha;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location, expiry_date) values
    ('Ovos', 'ingrediente', cat_sec, 'un', 24, sup1, 'Geladeira 1', public.sp_today() + 3) returning id into p_ovos;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Granulado de chocolate', 'ingrediente', cat_choc, 'kg', 0.5, sup1, 'Despensa B') returning id into p_gran;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Coco ralado', 'ingrediente', cat_sec, 'kg', 1.6, sup1, 'Despensa C') returning id into p_coco;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Forminha nº 4 dourada', 'embalagem', cat_emb, 'un', 300, sup3, 'Armário embalagens') returning id into p_forminha;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Pote 250ml com tampa', 'embalagem', cat_emb, 'un', 30, sup3, 'Armário embalagens') returning id into p_pote;
  insert into products (name, kind, category_id, unit, min_qty, supplier_id, storage_location) values
    ('Caixa presente 4 doces', 'embalagem', cat_emb, 'un', 20, sup3, 'Armário embalagens') returning id into p_caixa;

  insert into products (name, kind, category_id, unit, min_qty, sale_price, ncm) values
    ('Brigadeiro tradicional', 'produto_acabado', cat_brig, 'un', 30, 4.50, '18069000') returning id into f_brig;
  insert into products (name, kind, category_id, unit, min_qty, sale_price, ncm) values
    ('Beijinho', 'produto_acabado', cat_brig, 'un', 25, 4.50, '17049090') returning id into f_beij;
  insert into products (name, kind, category_id, unit, min_qty, sale_price, ncm) values
    ('Brigadeiro gourmet', 'produto_acabado', cat_brig, 'un', 20, 6.50, '18069000') returning id into f_gour;
  insert into products (name, kind, category_id, unit, min_qty, sale_price, ncm) values
    ('Bolo de pote de chocolate', 'produto_acabado', cat_conf, 'un', 8, 14.00, '19059090') returning id into f_pote;
  insert into products (name, kind, category_id, unit, min_qty, sale_price, ncm) values
    ('Brownie', 'produto_acabado', cat_conf, 'un', 10, 9.00, '19059090') returning id into f_brow;
  insert into products (name, kind, category_id, unit, min_qty, sale_price, ncm) values
    ('Trufa de chocolate', 'produto_acabado', cat_brig, 'un', 15, 5.50, '18069000') returning id into f_truf;

  finished := array[f_brig, f_beij, f_gour, f_pote, f_brow, f_truf];
  prices   := array[4.50, 4.50, 6.50, 14.00, 9.00, 5.50];

  -- ---------------- fichas técnicas
  insert into recipes (name, product_id, yield_qty, prep_time_minutes, responsible, instructions) values
    ('Brigadeiro tradicional', f_brig, 25, 50, 'Ana', 'Cozinhar em fogo baixo até desgrudar da panela. Esfriar, enrolar e passar no granulado.') returning id into r_brig;
  insert into recipe_items (recipe_id, ingredient_id, quantity) values
    (r_brig, p_lc, 1), (r_brig, p_cl, 0.5), (r_brig, p_cacau, 0.04), (r_brig, p_mant, 0.02), (r_brig, p_gran, 0.1), (r_brig, p_forminha, 25);
  insert into recipes (name, product_id, yield_qty, prep_time_minutes, responsible) values
    ('Beijinho', f_beij, 25, 45, 'Ana') returning id into r_beij;
  insert into recipe_items (recipe_id, ingredient_id, quantity) values
    (r_beij, p_lc, 1), (r_beij, p_coco, 0.1), (r_beij, p_mant, 0.02), (r_beij, p_forminha, 25);
  insert into recipes (name, product_id, yield_qty, prep_time_minutes, responsible) values
    ('Brigadeiro gourmet', f_gour, 20, 60, 'Ana') returning id into r_gour;
  insert into recipe_items (recipe_id, ingredient_id, quantity) values
    (r_gour, p_lc, 1), (r_gour, p_cl, 1), (r_gour, p_choc, 0.15), (r_gour, p_mant, 0.02), (r_gour, p_forminha, 20);
  insert into recipes (name, product_id, yield_qty, prep_time_minutes, responsible) values
    ('Bolo de pote de chocolate', f_pote, 8, 90, 'Bruno') returning id into r_pote;
  insert into recipe_items (recipe_id, ingredient_id, quantity) values
    (r_pote, p_farinha, 0.25), (r_pote, p_acucar, 0.2), (r_pote, p_ovos, 4), (r_pote, p_cacau, 0.05), (r_pote, p_lc, 1), (r_pote, p_cl, 1), (r_pote, p_pote, 8);
  insert into recipes (name, product_id, yield_qty, prep_time_minutes, responsible) values
    ('Brownie', f_brow, 12, 70, 'Bruno') returning id into r_brow;
  insert into recipe_items (recipe_id, ingredient_id, quantity) values
    (r_brow, p_choc, 0.3), (r_brow, p_mant, 0.2), (r_brow, p_acucar, 0.3), (r_brow, p_ovos, 4), (r_brow, p_farinha, 0.15);
  insert into recipes (name, product_id, yield_qty, prep_time_minutes, responsible) values
    ('Trufa de chocolate', f_truf, 20, 60, 'Ana') returning id into r_truf;
  insert into recipe_items (recipe_id, ingredient_id, quantity) values
    (r_truf, p_choc, 0.4), (r_truf, p_cl, 1), (r_truf, p_forminha, 20);
  recipes := array[r_brig, r_beij, r_gour, r_pote, r_brow, r_truf];
  batch   := array[42, 30, 46, 14, 18, 40];
  target  := array[70, 70, 70, 30, 30, 70]; -- estoque-alvo de cada doce (produção repõe até aqui)

  -- ---------------- equipe
  insert into employees (name, role_title, admission_date, salary, contract_type, phone) values
    ('Ana Souza (fictícia)', 'Confeiteira', today - 400, 2100, 'clt', '(11) 98888-0001') returning id into e1;
  insert into employees (name, role_title, admission_date, salary, contract_type, phone) values
    ('Bruno Lima (fictício)', 'Auxiliar de produção', today - 200, 1550, 'clt', '(11) 98888-0002') returning id into e2;
  insert into employees (name, role_title, admission_date, salary, contract_type, phone) values
    ('Carla Mendes (fictícia)', 'Atendente', today - 120, 1400, 'informal', '(11) 98888-0003') returning id into e3;

  -- ---------------- capital inicial
  select id into fin_cat from financial_categories where name = 'Aporte de capital / Saldo inicial';
  insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at, payment_method)
  values ('receita', fin_cat, 'Saldo inicial do caixa', 8000, start, start, 'pago', start, 'transferencia');

  -- ---------------- dia a dia
  d := start;
  while d <= today loop
    -- compras quinzenais (insumos) e mensais (embalagens)
    if (d - start) % 14 = 0 then
      insert into purchases (supplier_id, purchase_date, invoice_number, payment_method, is_paid, paid_at, due_date, freight)
      values (sup1, d, (1000 + (d - start))::text,
              case when d >= today - 14 then 'boleto' else 'pix' end,
              d < today - 14, case when d < today - 14 then d end, case when d >= today - 14 then d + 12 end, 18)
      returning id into pur;
      insert into purchase_items (purchase_id, product_id, quantity, unit_cost) values
        (pur, p_choc, 11, 49.90), (pur, p_cacau, 1.3, 39.90), (pur, p_acucar, 6, 4.79), (pur, p_farinha, 5.5, 5.49),
        (pur, p_ovos, 100, 0.85), (pur, p_gran, 1.1, 29.90), (pur, p_coco, 1.1, 34.90);
      perform purchase_confirm(pur);

      insert into purchases (supplier_id, purchase_date, invoice_number, payment_method, is_paid, paid_at, due_date)
      values (sup2, d, (5000 + (d - start))::text, 'pix', d < today - 7, case when d < today - 7 then d end, case when d >= today - 7 then d + 10 end)
      returning id into pur;
      insert into purchase_items (purchase_id, product_id, quantity, unit_cost) values
        (pur, p_lc, 50, 6.29), (pur, p_cl, 48, 3.49), (pur, p_mant, 3, 44.90);
      perform purchase_confirm(pur);
    end if;
    if (d - start) % 28 = 0 then
      insert into purchases (supplier_id, purchase_date, invoice_number, payment_method, is_paid, paid_at)
      values (sup3, d, (9000 + (d - start))::text, 'cartao_credito', true, d) returning id into pur;
      insert into purchase_items (purchase_id, product_id, quantity, unit_cost) values
        (pur, p_forminha, 2200, 0.07), (pur, p_pote, 250, 1.20), (pur, p_caixa, 50, 2.50);
      perform purchase_confirm(pur);
    end if;

    -- produção a cada 2 dias
    if (d - start) % 2 = 0 and d < today then
      insert into production_orders (production_date, responsible) values (d, 'Ana') returning id into ord;
      for k in 1..6 loop
        select current_qty into cur from products where id = finished[k];
        qtt := (ceil(greatest(target[k] - cur, 0) / 5.0) * 5)::int;
        if qtt > 0 then
          insert into production_items (order_id, recipe_id, product_id, planned_qty) values (ord, recipes[k], finished[k], qtt);
        end if;
      end loop;
      if exists (select 1 from production_items where order_id = ord) then
        perform production_register(ord,
          (select jsonb_agg(jsonb_build_object('item_id', id, 'produced_qty', planned_qty)) from production_items where order_id = ord),
          true, true);
      else
        delete from production_orders where id = ord;
      end if;
    end if;

    -- feiras (duas encerradas no passado)
    if d in (today - 45, today - 17) then
      insert into fairs (name, location, fair_date, start_time, end_time, responsible, expected_expenses)
      values (case when d = today - 45 then 'Feira Gastronômica da Praça' else 'Feira de Artesanato do Parque' end,
              case when d = today - 45 then 'Praça Central' else 'Parque Municipal' end, d, '09:00', '17:00', 'Carla', 150)
      returning id into fair;
      insert into fair_products (fair_id, product_id, qty_sent, sale_price) values
        (fair, f_brig, 40, 5.00), (fair, f_gour, 30, 7.00), (fair, f_brow, 20, 10.00), (fair, f_truf, 30, 6.00);
      perform fair_dispatch(fair, true);
      for fr in select * from fair_products where fair_id = fair loop
        sold := floor(fr.dispatched_qty * (0.65 + random() * 0.25))::int;
        while sold > 0 loop
          qtt := least(sold, 1 + floor(random() * 4)::int);
          perform fair_sale_register(fair, jsonb_build_object(
            'payment_method', (array['dinheiro','pix','cartao_debito','cartao_credito'])[1 + floor(random() * 4)::int],
            'sold_at', ((d + make_interval(hours => 9 + floor(random() * 8)::int, mins => floor(random() * 60)::int))::timestamp at time zone 'America/Sao_Paulo'),
            'items', jsonb_build_array(jsonb_build_object('product_id', fr.product_id, 'quantity', qtt))));
          sold := sold - qtt;
        end loop;
      end loop;
      perform fair_expense_add(fair, jsonb_build_object('category', 'taxa_participacao', 'amount', 80, 'expense_date', d, 'payment_method', 'pix'));
      perform fair_expense_add(fair, jsonb_build_object('category', 'alimentacao', 'amount', 38, 'expense_date', d, 'payment_method', 'dinheiro'));
      perform fair_expense_add(fair, jsonb_build_object('category', 'estacionamento', 'amount', 15, 'expense_date', d, 'payment_method', 'dinheiro'));
      perform fair_close(fair, (
        select jsonb_agg(jsonb_build_object('id', fp.id,
          'qty_returned', greatest(0, fp.dispatched_qty - s.sold - 1), 'qty_lost', least(1, fp.dispatched_qty - s.sold), 'qty_damaged', 0))
          from fair_products fp
          cross join lateral (select coalesce(sum(quantity), 0) as sold from fair_sales x where x.fair_id = fp.fair_id and x.product_id = fp.product_id and not x.cancelled) s
         where fp.fair_id = fair));
    end if;

    -- vendas do dia
    n := 11 + floor(random() * 5)::int + case when extract(isodow from d) in (5, 6) then 5 else 0 end;
    for i in 1..n loop
      h := 9 + floor(random() * 10)::int;
      continue when d = today and h >= now_h;
      rnd := random();
      v_origin := case when rnd < 0.6 then 'loja' when rnd < 0.82 then 'encomenda' else 'delivery' end;
      pay := (array['pix','pix','dinheiro','cartao_debito','cartao_credito'])[1 + floor(random() * 5)::int];
      paid := not (v_origin = 'encomenda' and random() < 0.35);
      items := '[]'::jsonb;
      for k in 1..(1 + floor(random() * 3)::int) loop
        qtt := floor(random() * 6)::int + 1;
        j := 1 + floor(random() * 6)::int;
        if j in (4, 5) then qtt := 1 + floor(random() * 2)::int; end if;
        items := items || jsonb_build_array(jsonb_build_object('product_id', finished[j], 'quantity', qtt, 'unit_price', prices[j]));
      end loop;
      ts := (d + make_interval(hours => h, mins => floor(random() * 60)::int))::timestamp at time zone 'America/Sao_Paulo';
      perform sale_create(jsonb_build_object(
        'sale_date', ts, 'origin', v_origin, 'payment_method', pay, 'is_paid', paid,
        'due_date', case when paid then null else d + 7 end,
        'customer_name', case when v_origin = 'loja' then null else (array['Mariana','João Pedro','Fernanda','Lucas','Patrícia','Rafael','Beatriz'])[1 + floor(random() * 7)::int] end,
        'items', items), true);
    end loop;

    -- perdas ocasionais
    if (d - start) % 9 = 4 and d < today then
      perform waste_register(jsonb_build_object('product_id', finished[1 + floor(random() * 6)::int], 'quantity', 2 + floor(random() * 3)::int,
        'reason', (array['vencido','sobra_producao','danificado'])[1 + floor(random() * 3)::int], 'waste_date', d, 'responsible', 'Ana'), true);
    end if;

    d := d + 1;
  end loop;

  -- ---------------- despesas fixas e folha (por mês)
  m := date_trunc('month', start)::date;
  while m <= date_trunc('month', today)::date loop
    -- aluguel dia 5
    if m + 4 >= start then
      insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at, payment_method)
      select 'despesa', id, 'Aluguel do ponto — ' || to_char(m, 'MM/YYYY'), 1500, m + 4, m + 4,
             case when m + 4 <= today then 'pago' else 'pendente' end, case when m + 4 <= today then m + 4 end, 'boleto'
        from financial_categories where name = 'Aluguel';
    end if;
    -- energia (dia 10), água (dia 12), taxas da maquininha (dia 20)
    if m + 9 >= start then
      insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at, payment_method)
      select 'despesa', id, 'Conta de energia — ' || to_char(m, 'MM/YYYY'), 290 + floor(random() * 80), m + 9, m + 9,
             case when m + 9 < today - 3 then 'pago' else 'pendente' end, case when m + 9 < today - 3 then m + 9 end, 'boleto'
        from financial_categories where name = 'Energia';
    end if;
    if m + 11 >= start and m + 11 <= today + 20 then
      insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at, payment_method)
      select 'despesa', id, 'Conta de água — ' || to_char(m, 'MM/YYYY'), 85 + floor(random() * 30), m + 11, m + 11,
             case when m + 11 <= today then 'pago' else 'pendente' end, case when m + 11 <= today then m + 11 end, 'pix'
        from financial_categories where name = 'Água';
    end if;
    if m + 19 >= start and m + 19 <= today then
      insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, paid_at, payment_method)
      select 'despesa', id, 'Taxas da maquininha — ' || to_char(m, 'MM/YYYY'), 70 + floor(random() * 40), m + 19, m + 19, 'pago', m + 19, 'outro'
        from financial_categories where name = 'Taxas';
    end if;
    -- folha: salário do mês anterior pago no dia 5; adiantamento no dia 20
    if m + 4 >= start then
      perform payroll_register(jsonb_build_object('employee_id', e.id, 'type', 'salario',
          'amount', case when e.contract_type = 'clt' then e.salary - round(e.salary * 0.4) else e.salary end,
          'description', case when e.contract_type = 'clt' then 'Saldo do salário (60%)' else 'Salário' end,
          'reference_month', (m - interval '1 month')::date,
          'status', case when m + 4 <= today then 'pago' else 'pendente' end,
          'payment_date', case when m + 4 <= today then m + 4 end, 'payment_method', 'pix', 'due_date', m + 4))
        from employees e;
    end if;
    if m + 19 >= start and m + 19 <= today then
      perform payroll_register(jsonb_build_object('employee_id', e.id, 'type', 'adiantamento', 'amount', round(e.salary * 0.4), 'description', 'Adiantamento quinzenal (40%)',
          'reference_month', m, 'status', 'pago', 'payment_date', m + 19, 'payment_method', 'pix'))
        from employees e where e.contract_type = 'clt';
    end if;
    m := (m + interval '1 month')::date;
  end loop;

  -- encomendas antigas já recebidas (as recentes continuam "a receber")
  perform set_config('app.sys_op', 'on', true);
  update financial_transactions set status = 'pago', paid_at = due_date + 1
   where source_type = 'venda' and status = 'pendente' and due_date < today - 2;
  update sales s set is_paid = true from financial_transactions t
   where t.id = s.financial_transaction_id and t.status = 'pago' and not s.is_paid;
  perform set_config('app.sys_op', 'off', true);

  -- contas a vencer nos próximos dias
  insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, payment_method)
  select 'despesa', id, 'Internet e telefone', 129.90, today, today + 3, 'pendente', 'boleto' from financial_categories where name = 'Outras despesas';
  insert into financial_transactions (type, category_id, description, amount, competence_date, due_date, status, payment_method)
  select 'despesa', id, 'Manutenção da batedeira planetária', 260, today, today + 6, 'pendente', 'pix' from financial_categories where name = 'Manutenção';

  -- ---------------- próxima feira (planejada) e produção de hoje (planejada)
  insert into fairs (name, location, fair_date, start_time, end_time, responsible, expected_expenses)
  values ('Feira Noturna do Centro', 'Rua Coberta', today + 6, '18:00', '23:00', 'Carla', 120) returning id into fair;
  insert into fair_products (fair_id, product_id, qty_sent, sale_price) values (fair, f_brig, 50, 5.00), (fair, f_truf, 30, 6.00), (fair, f_brow, 20, 10.00);

  insert into production_orders (production_date, responsible, notes) values (today, 'Ana', 'Produção para encomendas do fim de semana') returning id into ord;
  insert into production_items (order_id, recipe_id, product_id, planned_qty) values
    (ord, r_brig, f_brig, 50), (ord, r_gour, f_gour, 40), (ord, r_pote, f_pote, 16);

  -- nota de saída aguardando envio (vinculada à última venda)
  insert into invoices (direction, model, customer_name, amount, status, sale_id, issue_date)
  select 'saida', 'NFC-e', coalesce(customer_name, 'Consumidor'), total, 'aguardando_envio', id, (sale_date at time zone 'America/Sao_Paulo')::date
    from sales where status = 'concluida' and origin <> 'feira' order by sale_date desc limit 1;

  -- ---------------- datas realistas no histórico (as funções gravam "agora")
  perform set_config('app.sys_op', 'on', true);
  update stock_movements sm set created_at = s.sale_date from sales s where sm.reference_type = 'venda' and sm.reference_id = s.id;
  update stock_movements sm set created_at = (p.purchase_date + time '10:00') at time zone 'America/Sao_Paulo' from purchases p where sm.reference_type = 'compra' and sm.reference_id = p.id;
  update stock_movements sm set created_at = (o.production_date + time '14:00') at time zone 'America/Sao_Paulo' from production_orders o where sm.reference_type = 'producao' and sm.reference_id = o.id;
  update stock_movements sm set created_at = (f.fair_date + time '08:00') at time zone 'America/Sao_Paulo' from fairs f where sm.reference_type = 'feira' and sm.reference_id = f.id and sm.movement_type = 'feira_saida';
  update stock_movements sm set created_at = (f.fair_date + time '18:00') at time zone 'America/Sao_Paulo' from fairs f where sm.reference_type = 'feira' and sm.reference_id = f.id and sm.movement_type = 'feira_retorno';
  update stock_movements sm set created_at = (w.waste_date + time '17:00') at time zone 'America/Sao_Paulo' from waste_records w where sm.reference_type = 'desperdicio' and sm.reference_id = w.id;
  update stock_movements set created_at = (start + time '08:00') at time zone 'America/Sao_Paulo' where movement_type = 'saldo_inicial';
  update fairs set closed_at = (fair_date + time '18:30') at time zone 'America/Sao_Paulo' where status = 'encerrada';
  update production_orders set completed_at = (production_date + time '16:00') at time zone 'America/Sao_Paulo', started_at = (production_date + time '08:00') at time zone 'America/Sao_Paulo' where status = 'concluido';
  update sales set created_at = sale_date;
end
$seed$;
`;

export async function seedDemo(pg: PGlite, progress: (m: string) => void) {
  progress('Gerando 70 dias de movimento da doceria...');
  await pg.exec(SEED_SQL);
}
