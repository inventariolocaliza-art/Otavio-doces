// Teste de fumaça ponta a ponta contra um Supabase LOCAL (npx supabase start).
// Uso: node scripts/e2e-smoke.mjs   (lê VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY de .env.local)
// Cria usuários de teste apenas no ambiente local. NÃO execute contra produção.
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split('=')));
const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_ANON_KEY;
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('Este teste só roda contra Supabase local.');

let fails = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name} ${extra}`); if (!cond) fails++; };
const must = (r, name) => { if (r.error) { ok(name, false, JSON.stringify(r.error)); return null; } ok(name, true); return r.data; };

const stamp = Date.now();
const owner = createClient(url, key, { auth: { persistSession: false } });
const emp = createClient(url, key, { auth: { persistSession: false } });

must(await owner.auth.signUp({ email: `dono${stamp}@teste.local`, password: 'senha123', options: { data: { full_name: 'Dono Teste' } } }), 'signup proprietário');
const { data: me } = await owner.from('profiles').select('*').single();
ok('perfil do 1º usuário', me && (me.role === 'owner' || me.role === 'employee'), `role=${me?.role}`);
const isOwner = me?.role === 'owner';
if (!isOwner) { console.log('Banco já tem proprietário: rode em um banco limpo (npx supabase db reset).'); process.exit(1); }

// Cadastros
const cat = must(await owner.from('product_categories').insert({ name: `Chocolates ${stamp}` }).select().single(), 'categoria');
const sup = must(await owner.from('suppliers').insert({ name: 'Fornecedor Teste', document: String(stamp).slice(-14).padStart(14, '1') }).select().single(), 'fornecedor');
const ing = must(await owner.from('products').insert({ name: `Leite condensado ${stamp}`, kind: 'ingrediente', unit: 'un', current_qty: 3, avg_cost: 6, min_qty: 5, category_id: cat.id }).select('*, product_categories(name), suppliers(name)').single(), 'produto ingrediente (com joins)');
const choc = must(await owner.from('products').insert({ name: `Chocolate ${stamp}`, kind: 'ingrediente', unit: 'kg' }).select().single(), 'produto kg');
const brig = must(await owner.from('products').insert({ name: `Brigadeiro ${stamp}`, kind: 'produto_acabado', unit: 'un', sale_price: 5, ncm: '18069000' }).select().single(), 'produto acabado');

// Compra: rascunho → itens → confirmar
const pur = must(await owner.from('purchases').insert({ supplier_id: sup.id, payment_method: 'boleto', is_paid: false, due_date: '2026-12-10', freight: 5, invoice_number: '123' }).select().single(), 'compra rascunho');
must(await owner.from('purchase_items').insert([{ purchase_id: pur.id, product_id: ing.id, quantity: 10, unit_cost: 7 }, { purchase_id: pur.id, product_id: choc.id, quantity: 2, unit_cost: 40 }]).select(), 'itens da compra');
must(await owner.rpc('purchase_confirm', { p_id: pur.id }), 'confirmar compra');
ok('confirmar 2x bloqueado', !!(await owner.rpc('purchase_confirm', { p_id: pur.id })).error);
must(await owner.from('purchases').select('*, suppliers(name)').eq('id', pur.id).single(), 'lista compras (join fornecedor)');
const invs = must(await owner.from('invoices').select('*, suppliers(name)').eq('purchase_id', pur.id), 'nota de entrada automática');
ok('nota de entrada criada', invs?.length === 1);

// Ficha técnica + produção
const rec = must(await owner.from('recipes').insert({ name: 'Brigadeiro', product_id: brig.id, yield_qty: 30 }).select().single(), 'receita');
must(await owner.from('recipe_items').insert([{ recipe_id: rec.id, ingredient_id: ing.id, quantity: 1 }, { recipe_id: rec.id, ingredient_id: choc.id, quantity: 0.05 }]).select(), 'itens receita');
must(await owner.from('recipes').select('*, products(name, unit, sale_price)'), 'lista receitas');
must(await owner.from('v_recipe_costs').select('recipe_id, total_cost, unit_cost, ingredients'), 'view custo receitas');
const ord = must(await owner.from('production_orders').insert({ responsible: 'Ana' }).select().single(), 'ordem produção');
const pit = must(await owner.from('production_items').insert({ order_id: ord.id, recipe_id: rec.id, product_id: brig.id, planned_qty: 60 }).select().single(), 'item produção');
must(await owner.from('production_orders').update({ status: 'em_producao', started_at: new Date().toISOString() }).eq('id', ord.id), 'iniciar produção');
must(await owner.rpc('production_register', { p_order: ord.id, p_items: [{ item_id: pit.id, produced_qty: 60 }], p_finalize: true, p_allow_negative: false }), 'concluir produção');
must(await owner.from('production_orders').select('*, production_items(*, products(name, unit), recipes(name, yield_qty))').eq('id', ord.id), 'ordens (joins aninhados)');

// Vendas
const s1 = must(await owner.rpc('sale_create', { p: { origin: 'loja', payment_method: 'pix', items: [{ product_id: brig.id, quantity: 10, unit_price: 5 }] }, p_allow_negative: false }), 'venda balcão');
must(await owner.rpc('sale_create', { p: { origin: 'encomenda', customer_name: 'Maria', payment_method: 'pix', is_paid: false, due_date: '2026-12-01', items: [{ product_id: brig.id, quantity: 5, unit_price: 6 }] }, p_allow_negative: false }), 'encomenda a receber');
const err = (await owner.rpc('sale_create', { p: { origin: 'loja', payment_method: 'pix', items: [{ product_id: brig.id, quantity: 9999, unit_price: 5 }] }, p_allow_negative: false })).error;
ok('venda sem estoque bloqueada', err?.message?.startsWith('ESTOQUE_INSUFICIENTE'));
must(await owner.from('sales').select('*, fairs(name)').limit(5), 'lista vendas (join feira)');
const items = must(await owner.from('sale_items').select('*, products(name, unit)').eq('sale_id', s1), 'itens venda');
must(await owner.rpc('sale_return', { p_id: s1, p_items: [{ sale_item_id: items[0].id, quantity: 1 }], p_restock: true, p_reason: 'teste' }), 'devolução');
must(await owner.rpc('rpt_sales_by_product', { p_start: '2026-01-01', p_end: '2026-12-31' }), 'rpt vendas por produto');

// Desperdício
must(await owner.rpc('waste_register', { p: { product_id: brig.id, quantity: 2, reason: 'vencido', waste_date: '2026-11-21' }, p_allow_negative: false }), 'registrar perda');
must(await owner.from('waste_records').select('*, products(name)'), 'lista perdas');

// Feira completa
const fair = must(await owner.from('fairs').insert({ name: 'Feira Teste', fair_date: '2026-11-21' }).select().single(), 'feira');
const fp = must(await owner.from('fair_products').insert({ fair_id: fair.id, product_id: brig.id, qty_sent: 20, sale_price: 6 }).select().single(), 'produto da feira');
must(await owner.rpc('fair_dispatch', { p_fair: fair.id, p_allow_negative: false }), 'saída da feira');
must(await owner.rpc('fair_sale_register', { p_fair: fair.id, p: { payment_method: 'dinheiro', items: [{ product_id: brig.id, quantity: 15, unit_price: 6 }] } }), 'venda na feira');
must(await owner.rpc('fair_expense_add', { p_fair: fair.id, p: { category: 'taxa_participacao', amount: 40, is_paid: true, payment_method: 'pix' } }), 'despesa da feira');
must(await owner.from('fair_products').select('*, products(name, unit, current_qty, avg_cost)').eq('fair_id', fair.id), 'fair_products (join)');
must(await owner.from('fair_sales').select('*, products(name, unit), sales(sale_number)').eq('fair_id', fair.id), 'fair_sales (joins)');
must(await owner.rpc('fair_close', { p_fair: fair.id, p_items: [{ id: fp.id, qty_returned: 4, qty_lost: 1, qty_damaged: 0 }] }), 'fechamento da feira');
const fr = must(await owner.from('v_fair_results').select('*').eq('fair_id', fair.id).single(), 'resultado da feira');
ok('faturamento da feira = 90', Number(fr?.revenue) === 90, `(${fr?.revenue})`);

// Financeiro
const fcats = must(await owner.from('financial_categories').select('*').order('name'), 'categorias financeiras');
const energia = fcats.find((c) => c.name === 'Energia');
must(await owner.from('financial_transactions').insert({ type: 'despesa', category_id: energia.id, description: 'Luz', amount: 100, due_date: '2026-11-10' }), 'lançamento manual');
const txs = must(await owner.from('financial_transactions').select('*, financial_categories(name)').eq('status', 'pendente').order('due_date'), 'contas em aberto (join)');
const luz = txs.find((t) => t.description === 'Luz');
must(await owner.rpc('fin_settle', { p_id: luz.id, p_paid_at: '2026-11-12', p_method: 'pix' }), 'baixa pagamento');
ok('excluir lançamento não tem efeito', (await owner.from('financial_transactions').delete().eq('id', luz.id).select()).data?.length === 0);

// Folha
const e1 = must(await owner.from('employees').insert({ name: 'Ana', salary: 1800 }).select().single(), 'funcionário');
must(await owner.rpc('payroll_register', { p: { employee_id: e1.id, type: 'salario', amount: 1800, status: 'pago', payment_date: '2026-11-05', reference_month: '2026-11-01' } }), 'folha');
must(await owner.from('payroll_records').select('*, employees(name)'), 'lista folha (join)');

// Notas, inventário, auditoria, relatórios, dashboard
must(await owner.from('invoices').insert({ direction: 'saida', model: 'NFC-e', status: 'aguardando_envio', amount: 10 }), 'nota de saída aguardando envio');
ok('nota autorizada manual bloqueada', !!(await owner.from('invoices').insert({ direction: 'saida', status: 'autorizada', amount: 1 })).error);
must(await owner.rpc('inventory_apply', { p_items: [{ product_id: choc.id, counted_qty: 1.8 }], p_notes: 'teste' }), 'inventário');
must(await owner.from('stock_movements').select('*, products(name, unit)').limit(20), 'movimentações (join)');
must(await owner.from('audit_logs').select('*').limit(5), 'auditoria');
for (const [fn, args] of [['rpt_monthly', { p_start: '2026-01-01', p_end: '2026-12-31' }], ['rpt_cash_flow', { p_start: '2026-11-01', p_end: '2026-11-30' }],
  ['rpt_expenses_by_category', { p_start: '2026-11-01', p_end: '2026-11-30' }], ['rpt_purchases_by_supplier', { p_start: '2026-01-01', p_end: '2026-12-31' }],
  ['rpt_production', { p_start: '2026-01-01', p_end: '2026-12-31' }], ['rpt_waste', { p_start: '2026-01-01', p_end: '2026-12-31' }],
  ['rpt_payroll', { p_start: '2026-11-01', p_end: '2026-11-30' }], ['rpt_sales_by_origin', { p_start: '2026-01-01', p_end: '2026-12-31' }],
  ['rpt_revenue_comparison', { p_year: 2026 }]]) must(await owner.rpc(fn, args), fn);
const dash = must(await owner.rpc('dashboard', { p_start: '2026-11-01', p_end: '2026-11-30' }), 'dashboard');
console.log('   dashboard:', JSON.stringify({ revenue: dash?.revenue, cmv: dash?.cmv, opex: dash?.opex, net_profit: dash?.net_profit, balance: dash?.balance, stock_value: dash?.stock_value }));

// Storage
const up = await owner.storage.from('documentos').upload(`compras/teste-${stamp}.txt`, new Blob(['nota']), { contentType: 'text/plain' });
ok('upload documento privado', !up.error, up.error?.message ?? '');
const sig = await owner.storage.from('documentos').createSignedUrl(`compras/teste-${stamp}.txt`, 60);
ok('link temporário', !!sig.data?.signedUrl);

// Funcionário: pendente → liberado só com vendas
must(await emp.auth.signUp({ email: `func${stamp}@teste.local`, password: 'senha123', options: { data: { full_name: 'Func' } } }), 'signup funcionário');
const { data: ep } = await emp.from('profiles').select('*').single();
ok('funcionário entra bloqueado', ep && !ep.active && ep.role === 'employee');
ok('bloqueado não vê produtos', (await emp.from('products').select('id')).data?.length === 0);
must(await owner.from('profiles').update({ active: true, modules: ['vendas'] }).eq('id', ep.id), 'proprietário libera vendas');
ok('funcionário vê produtos', (await emp.from('products').select('id')).data?.length > 0);
ok('funcionário não vê financeiro', (await emp.from('financial_transactions').select('id')).data?.length === 0);
ok('funcionário não vê folha', (await emp.from('employees').select('id')).data?.length === 0);
ok('funcionário não se promove', !!(await emp.from('profiles').update({ role: 'owner' }).eq('id', ep.id)).error);
ok('funcionário sem permissão de compras', !!(await emp.rpc('purchase_confirm', { p_id: pur.id })).error);
ok('funcionário não chama função interna', !!(await emp.rpc('fn_stock_move', { p_product: brig.id, p_delta: 100, p_type: 'compra', p_unit_cost: 1, p_ref_type: null, p_ref_id: null, p_notes: null })).error);
must(await emp.rpc('sale_create', { p: { origin: 'loja', payment_method: 'dinheiro', items: [{ product_id: brig.id, quantity: 1, unit_price: 5 }] }, p_allow_negative: false }), 'funcionário registra venda');
const anon = createClient(url, key, { auth: { persistSession: false } });
ok('anônimo não lê nada', (await anon.from('products').select('id')).data?.length === 0 || !!(await anon.from('products').select('id')).error);

console.log(fails ? `\n${fails} FALHA(S)` : '\nTODOS OS TESTES PASSARAM');
process.exit(fails ? 1 : 0);
