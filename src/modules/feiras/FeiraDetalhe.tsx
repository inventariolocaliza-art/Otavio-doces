import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Pencil, Truck, Plus, Trash2, ShoppingBag, Ban, Lock, CalendarDays, MapPin, User, Minus, CheckCircle2, AlertTriangle,
} from 'lucide-react';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Fair, FairExpense, FairProduct, FairResult, FairSale } from '@/lib/types';
import { FAIR_EXPENSE_CATEGORIES, PAYMENT_METHODS, label } from '@/lib/constants';
import { brl, fmtDate, fmtDateTime, fmtTime, num, parseNum, pct, round2, todaySP, toInput } from '@/lib/format';
import { useFetch } from '@/hooks/useFetch';
import { useProducts, useProductOptions } from '@/hooks/useLookups';
import { useUI } from '@/contexts/UIContext';
import { Card, StatCard, StatusBadge, Badge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, NumberInput, Select } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { Combobox, PageHeader, Spinner, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';
import { FairForm } from './FeirasPage';

type Tab = 'produtos' | 'vendas' | 'despesas' | 'fechamento';

export default function FeiraDetalhe() {
  const { id } = useParams();
  const nav = useNavigate();
  const { toast, confirm, withStock } = useUI();
  const [tab, setTab] = useState<Tab>('produtos');
  const [editOpen, setEditOpen] = useState(false);

  const fair = useFetch(async () => must(await supabase.from('fairs').select('*').eq('id', id!).single()) as Fair, [id]);
  const result = useFetch(async () => must(await supabase.from('v_fair_results').select('*').eq('fair_id', id!).single()) as FairResult, [id]);
  const fps = useFetch(async () => must(await supabase.from('fair_products').select('*, products(name, unit, current_qty, avg_cost)').eq('fair_id', id!).order('created_at')) as FairProduct[], [id]);
  const sales = useFetch(async () => must(await supabase.from('fair_sales').select('*, products(name, unit), sales(sale_number)').eq('fair_id', id!).order('sold_at', { ascending: false })) as FairSale[], [id]);
  const expenses = useFetch(async () => must(await supabase.from('fair_expenses').select('*').eq('fair_id', id!).order('expense_date')) as FairExpense[], [id]);

  const reloadAll = () => { fair.reload(); result.reload(); fps.reload(); sales.reload(); expenses.reload(); };
  const f = fair.data;
  const r: FairResult | null = f?.status === 'encerrada' && f.closing_summary ? f.closing_summary : result.data;
  const open = f?.status === 'planejada' || f?.status === 'em_andamento';

  const soldBy = useMemo(() => {
    const m = new Map<string, number>();
    (sales.data ?? []).filter((s) => !s.cancelled).forEach((s) => m.set(s.product_id, (m.get(s.product_id) ?? 0) + Number(s.quantity)));
    return m;
  }, [sales.data]);
  const pendingDispatch = (fps.data ?? []).filter((p) => Number(p.qty_sent) !== Number(p.dispatched_qty));

  async function dispatch() {
    const ok = await confirm({
      title: 'Confirmar saída do estoque',
      message: (
        <div className="space-y-2">
          <p>Os produtos abaixo serão baixados do estoque central e passam a ficar na feira:</p>
          <ul className="list-disc pl-5 text-sm">
            {pendingDispatch.map((p) => {
              const d = p.qty_sent - p.dispatched_qty;
              return <li key={p.id}>{p.products?.name}: {d > 0 ? `saída de ${num(d)}` : `retorno de ${num(-d)}`} {p.products?.unit}</li>;
            })}
          </ul>
        </div>
      ),
      confirmLabel: 'Confirmar saída',
    });
    if (ok === null) return;
    try {
      const res = await withStock((allow) => rpc('fair_dispatch', { p_fair: id, p_allow_negative: allow }));
      if (res === undefined) return;
      toast.success('Saída confirmada. A feira está em andamento.');
      reloadAll();
    } catch (e) { toast.error(e); }
  }

  async function cancelFair() {
    const ok = await confirm({ title: 'Cancelar feira', message: 'A feira será marcada como cancelada (nenhum produto saiu do estoque).', danger: true, confirmLabel: 'Cancelar feira' });
    if (ok === null) return;
    const { error } = await supabase.from('fairs').update({ status: 'cancelada' }).eq('id', id!);
    if (error) return toast.error(error);
    toast.success('Feira cancelada.');
    reloadAll();
  }

  if (fair.loading && !f) return <Spinner />;
  if (!f) return <p className="text-sm text-gray-500">{fair.error ?? 'Feira não encontrada.'}</p>;

  return (
    <div>
      <button onClick={() => nav('/feiras')} className="mb-3 inline-flex items-center gap-1 text-sm text-forest hover:underline"><ArrowLeft className="h-4 w-4" /> Voltar para feiras</button>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{f.name} <StatusBadge status={f.status} /></span>}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-1"><CalendarDays className="h-4 w-4" />{fmtDate(f.fair_date)}{f.start_time && ` · ${f.start_time.slice(0, 5)}${f.end_time ? '–' + f.end_time.slice(0, 5) : ''}`}</span>
            {f.location && <span className="flex items-center gap-1"><MapPin className="h-4 w-4" />{f.location}</span>}
            {f.responsible && <span className="flex items-center gap-1"><User className="h-4 w-4" />{f.responsible}</span>}
          </span>
        }
        actions={open && (
          <>
            {f.status === 'planejada' && pendingDispatch.every((p) => p.dispatched_qty === 0) && (fps.data ?? []).every((p) => p.dispatched_qty === 0) && (
              <Button variant="ghost" icon={<Ban className="h-4 w-4" />} onClick={cancelFair}>Cancelar feira</Button>
            )}
            <Button variant="outline" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditOpen(true)}>Editar</Button>
            {pendingDispatch.length > 0 && <Button variant="secondary" icon={<Truck className="h-4 w-4" />} onClick={dispatch}>Confirmar saída ({pendingDispatch.length})</Button>}
          </>
        )}
      />

      {f.status === 'encerrada' && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <Lock className="h-4 w-4" /> Feira encerrada definitivamente em {fmtDateTime(f.closed_at)}. Os valores abaixo são o fechamento registrado.
        </div>
      )}

      {r && (
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          <StatCard label="Levado" value={num(r.total_sent)} tone="forest" />
          <StatCard label="Vendido" value={num(r.total_sold)} tone="green" />
          <StatCard label="Devolvido" value={num(r.total_returned)} tone="blue" />
          <StatCard label="Perdido" value={num(r.total_lost)} tone="red" />
          <StatCard label="Faturamento" value={brl(r.revenue)} />
          <StatCard label="Despesas" value={brl(r.expenses)} tone="amber" hint={f.expected_expenses ? `Previsto: ${brl(f.expected_expenses)}` : undefined} />
          <StatCard label="Custo vendido" value={brl(r.cmv)} hint={r.loss_cost ? `Perdas: ${brl(r.loss_cost)}` : undefined} />
          <StatCard label="Lucro líquido" value={brl(r.profit)} hint={`Margem ${pct(r.margin)}`} highlight />
        </div>
      )}

      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'produtos', label: '1. Produtos levados' },
        { value: 'vendas', label: '2. Vendas' },
        { value: 'despesas', label: '3. Despesas' },
        { value: 'fechamento', label: f.status === 'encerrada' ? '4. Conferência' : '4. Retorno e fechamento' },
      ]} />

      {tab === 'produtos' && <ProductsTab fair={f} rows={fps.data ?? []} loading={fps.loading} soldBy={soldBy} onChanged={reloadAll} />}
      {tab === 'vendas' && <SalesTab fair={f} fps={fps.data ?? []} sales={sales.data ?? []} soldBy={soldBy} onChanged={reloadAll} />}
      {tab === 'despesas' && <ExpensesTab fair={f} rows={expenses.data ?? []} onChanged={reloadAll} />}
      {tab === 'fechamento' && <ClosingTab fair={f} fps={fps.data ?? []} soldBy={soldBy} onChanged={reloadAll} />}

      <FairForm open={editOpen} onClose={() => setEditOpen(false)} fair={f} onSaved={reloadAll} />
    </div>
  );
}

// ---------------------------------------------------------------------------
function ProductsTab({ fair, rows, loading, soldBy, onChanged }: {
  fair: Fair; rows: FairProduct[]; loading: boolean; soldBy: Map<string, number>; onChanged: () => void;
}) {
  const { toast, confirm } = useUI();
  const products = useProducts();
  const options = useProductOptions(products.data, ['produto_acabado', 'mercadoria'], true);
  const [pid, setPid] = useState('');
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [edit, setEdit] = useState<Record<string, { qty: string; price: string }>>({});
  const open = fair.status === 'planejada' || fair.status === 'em_andamento';

  async function add() {
    const q = parseNum(qty); const p = parseNum(price);
    if (!pid) return toast.warning('Selecione o produto.');
    if (Number.isNaN(q) || q <= 0) return toast.warning('Informe a quantidade levada.');
    if (Number.isNaN(p) || p < 0) return toast.warning('Informe o preço de venda na feira.');
    if (rows.some((r) => r.product_id === pid)) return toast.warning('Este produto já está na lista. Altere a quantidade na linha dele.');
    const { error } = await supabase.from('fair_products').insert({ fair_id: fair.id, product_id: pid, qty_sent: q, sale_price: p });
    if (error) return toast.error(error);
    setPid(''); setQty(''); setPrice('');
    toast.success('Produto adicionado. Confirme a saída do estoque quando os produtos forem levados.');
    onChanged();
  }

  async function saveRow(r: FairProduct) {
    const e = edit[r.id]; if (!e) return;
    const q = parseNum(e.qty); const p = parseNum(e.price);
    if (Number.isNaN(q) || q < 0 || Number.isNaN(p) || p < 0) return toast.warning('Valores inválidos.');
    if (q < (soldBy.get(r.product_id) ?? 0)) return toast.warning('A quantidade levada não pode ser menor que a já vendida.');
    const { error } = await supabase.from('fair_products').update({ qty_sent: q, sale_price: p }).eq('id', r.id);
    if (error) return toast.error(error);
    setEdit((x) => { const y = { ...x }; delete y[r.id]; return y; });
    toast.success(q !== r.dispatched_qty ? 'Alterado. Confirme a saída para atualizar o estoque.' : 'Alterado.');
    onChanged();
  }

  async function remove(r: FairProduct) {
    const ok = await confirm({ title: 'Remover produto', message: `Remover ${r.products?.name} da feira?`, confirmLabel: 'Remover', danger: true });
    if (ok === null) return;
    const { error } = await supabase.from('fair_products').delete().eq('id', r.id);
    if (error) return toast.error(error);
    onChanged();
  }

  return (
    <Card padded={false} title="Controle de saída" subtitle="Produtos, quantidades, custo unitário e preço de venda na feira">
      {open && (
        <div className="grid gap-3 border-b border-gray-100 p-4 md:grid-cols-[1fr_140px_150px_auto] md:items-end">
          <Combobox label="Produto" value={pid} options={options}
            onChange={(v) => { setPid(v); const p = products.data?.find((x) => x.id === v); setPrice(toInput(p?.sale_price ?? null, 2)); }} />
          <NumberInput label="Quantidade levada" value={qty} onChange={(e) => setQty(e.target.value)} suffix={products.data?.find((x) => x.id === pid)?.unit} />
          <NumberInput label="Preço na feira (R$)" value={price} onChange={(e) => setPrice(e.target.value)} />
          <Button icon={<Plus className="h-4 w-4" />} onClick={add}>Adicionar</Button>
        </div>
      )}
      <DataTable rows={rows} loading={loading} rowKey={(r) => r.id} empty="Nenhum produto adicionado à feira."
        columns={[
          { key: 'p', header: 'Produto', render: (r) => <div><p className="font-medium">{r.products?.name}</p>{open && <p className="text-xs text-gray-500">Estoque central: {num(r.products?.current_qty)} {r.products?.unit}</p>}</div> },
          {
            key: 'q', header: 'Quantidade', align: 'right',
            render: (r) => edit[r.id] ? (
              <input inputMode="decimal" className="h-8 w-20 rounded-md border border-gray-300 px-2 text-right text-sm" value={edit[r.id].qty} onChange={(e) => setEdit({ ...edit, [r.id]: { ...edit[r.id], qty: e.target.value } })} />
            ) : <span className="tabular-nums">{num(r.qty_sent)} {r.products?.unit}</span>,
          },
          {
            key: 'd', header: 'Saída confirmada', align: 'right', hideOnMobile: true,
            render: (r) => r.dispatched_qty === r.qty_sent && r.dispatched_qty > 0 ? <Badge tone="green"><CheckCircle2 className="h-3 w-3" />{num(r.dispatched_qty)}</Badge>
              : <Badge tone="amber"><AlertTriangle className="h-3 w-3" />{num(r.dispatched_qty)} de {num(r.qty_sent)}</Badge>,
          },
          { key: 'c', header: 'Custo unit.', align: 'right', hideOnMobile: true, render: (r) => brl(r.dispatched_qty > 0 ? r.unit_cost : r.products?.avg_cost) },
          {
            key: 'pr', header: 'Preço venda', align: 'right',
            render: (r) => edit[r.id] ? (
              <input inputMode="decimal" className="h-8 w-20 rounded-md border border-gray-300 px-2 text-right text-sm" value={edit[r.id].price} onChange={(e) => setEdit({ ...edit, [r.id]: { ...edit[r.id], price: e.target.value } })} />
            ) : brl(r.sale_price),
          },
          { key: 'v', header: 'Vendido', align: 'right', render: (r) => <span className="font-semibold text-emerald-700">{num(soldBy.get(r.product_id) ?? 0)}</span> },
          {
            key: 'a', header: '', align: 'right',
            render: (r) => !open ? null : edit[r.id] ? (
              <div className="flex justify-end gap-1">
                <Button size="sm" onClick={() => saveRow(r)}>Salvar</Button>
                <Button size="sm" variant="ghost" onClick={() => setEdit((x) => { const y = { ...x }; delete y[r.id]; return y; })}>×</Button>
              </div>
            ) : (
              <div className="flex justify-end gap-1">
                <Button size="icon" variant="ghost" title="Editar" onClick={() => setEdit({ ...edit, [r.id]: { qty: toInput(r.qty_sent), price: toInput(r.sale_price, 2) } })}><Pencil className="h-4 w-4" /></Button>
                {r.dispatched_qty === 0 && <Button size="icon" variant="ghost" title="Remover" onClick={() => remove(r)}><Trash2 className="h-4 w-4 text-red-500" /></Button>}
              </div>
            ),
          },
        ]} />
      {open && <p className="border-t border-gray-100 px-4 py-3 text-xs text-gray-500">
        Fluxo: adicione os produtos → clique em <strong>Confirmar saída</strong> (baixa do estoque central) → registre as vendas → informe o retorno e encerre. Para levar reforço, aumente a quantidade e confirme a saída novamente.
      </p>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
function SalesTab({ fair, fps, sales, soldBy, onChanged }: {
  fair: Fair; fps: FairProduct[]; sales: FairSale[]; soldBy: Map<string, number>; onChanged: () => void;
}) {
  const { toast, confirm } = useUI();
  const [cart, setCart] = useState<Record<string, number>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [payment, setPayment] = useState('pix');
  const [busy, setBusy] = useState(false);
  const canSell = fair.status === 'em_andamento';
  const available = (fp: FairProduct) => Number(fp.dispatched_qty) - (soldBy.get(fp.product_id) ?? 0);
  const priceOf = (fp: FairProduct) => { const v = prices[fp.product_id]; const n = v === undefined ? fp.sale_price : parseNum(v); return Number.isNaN(n) ? 0 : n; };
  const total = round2(fps.reduce((s, fp) => s + (cart[fp.product_id] ?? 0) * priceOf(fp), 0));
  const count = Object.values(cart).reduce((a, b) => a + b, 0);

  useEffect(() => { setCart({}); setPrices({}); }, [fair.id]);

  const inc = (fp: FairProduct, d: number) => setCart((c) => {
    const next = Math.max(0, Math.min(available(fp), (c[fp.product_id] ?? 0) + d));
    return { ...c, [fp.product_id]: next };
  });

  async function register() {
    const items = fps.filter((fp) => (cart[fp.product_id] ?? 0) > 0).map((fp) => ({ product_id: fp.product_id, quantity: cart[fp.product_id], unit_price: priceOf(fp) }));
    if (!items.length) return toast.warning('Selecione os produtos vendidos.');
    setBusy(true);
    try {
      await rpc('fair_sale_register', { p_fair: fair.id, p: { payment_method: payment, items } });
      toast.success(`Venda de ${brl(total)} registrada.`);
      setCart({});
      onChanged();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }

  async function cancelSale(s: FairSale) {
    const r = await confirm({ title: `Cancelar venda nº ${s.sales?.sale_number}`, message: 'Todos os itens desta venda voltam a ficar disponíveis na feira e a receita é estornada.',
      reason: { label: 'Motivo', required: true }, danger: true, confirmLabel: 'Cancelar venda' });
    if (r === null) return;
    try { await rpc('sale_cancel', { p_id: s.sale_id, p_reason: r }); toast.success('Venda cancelada.'); onChanged(); } catch (e) { toast.error(e); }
  }

  const byPayment = useMemo(() => {
    const m = new Map<string, number>();
    sales.filter((s) => !s.cancelled).forEach((s) => m.set(s.payment_method, (m.get(s.payment_method) ?? 0) + Number(s.total)));
    return [...m.entries()];
  }, [sales]);

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
      <div className="space-y-5">
        {!canSell && fair.status === 'planejada' && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">Confirme a saída dos produtos para começar a registrar vendas.</div>
        )}
        {canSell && (
          <Card title="Registrar venda" subtitle="Toque nos produtos para adicionar">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {fps.filter((fp) => fp.dispatched_qty > 0).map((fp) => {
                const n = cart[fp.product_id] ?? 0; const av = available(fp);
                return (
                  <div key={fp.id} className={`rounded-xl border p-3 transition ${n ? 'border-gold bg-gold-50' : 'border-gray-200'} ${av <= 0 ? 'opacity-50' : ''}`}>
                    <button className="w-full text-left" disabled={av <= n} onClick={() => inc(fp, 1)}>
                      <p className="truncate text-sm font-medium">{fp.products?.name}</p>
                      <p className="text-xs text-gray-500">Disponível: {num(av - n)}</p>
                    </button>
                    <input inputMode="decimal" className="mt-1 h-7 w-full rounded border border-gray-200 px-2 text-xs" aria-label="Preço"
                      value={prices[fp.product_id] ?? toInput(fp.sale_price, 2)} onChange={(e) => setPrices({ ...prices, [fp.product_id]: e.target.value })} />
                    <div className="mt-2 flex items-center justify-between">
                      <button className="rounded-md bg-white p-1 ring-1 ring-gray-200 disabled:opacity-40" disabled={!n} onClick={() => inc(fp, -1)} aria-label="Menos"><Minus className="h-4 w-4" /></button>
                      <span className="text-lg font-semibold tabular-nums">{n}</span>
                      <button className="rounded-md bg-forest p-1 text-gold disabled:opacity-40" disabled={av <= n} onClick={() => inc(fp, 1)} aria-label="Mais"><Plus className="h-4 w-4" /></button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex flex-col gap-3 border-t border-gray-100 pt-4 sm:flex-row sm:items-end">
              <Select label="Forma de pagamento" value={payment} onChange={(e) => setPayment(e.target.value)} options={PAYMENT_METHODS} wrapClassName="sm:w-56" />
              <div className="flex-1 text-right"><p className="text-xs text-gray-500">{count} item(ns)</p><p className="font-serif text-2xl font-semibold text-forest">{brl(total)}</p></div>
              <Button size="lg" icon={<ShoppingBag className="h-5 w-5" />} loading={busy} onClick={register} disabled={!count}>Registrar</Button>
            </div>
          </Card>
        )}
        <Card title="Vendas registradas" padded={false}>
          <DataTable rows={sales} rowKey={(s) => s.id} empty="Nenhuma venda registrada nesta feira." rowClassName={(s) => (s.cancelled ? 'opacity-40 line-through' : '')}
            columns={[
              { key: 'h', header: 'Hora', render: (s) => fmtTime(s.sold_at) },
              { key: 'n', header: 'Venda', hideOnMobile: true, render: (s) => `#${s.sales?.sale_number}` },
              { key: 'p', header: 'Produto', render: (s) => s.products?.name },
              { key: 'q', header: 'Qtd.', align: 'right', render: (s) => num(s.quantity) },
              { key: 'v', header: 'Valor', align: 'right', render: (s) => brl(s.total) },
              { key: 'f', header: 'Pagamento', hideOnMobile: true, render: (s) => <span className="text-xs">{label(PAYMENT_METHODS, s.payment_method)}</span> },
              { key: 'a', header: '', align: 'right', render: (s) => !s.cancelled && fair.status === 'em_andamento' ? <Button size="icon" variant="ghost" title="Cancelar venda" onClick={() => cancelSale(s)}><Ban className="h-4 w-4 text-red-500" /></Button> : null },
            ]} />
        </Card>
      </div>
      <Card title="Arrecadação por forma de pagamento">
        {byPayment.length === 0 ? <p className="text-sm text-gray-500">Sem vendas ainda.</p> : (
          <ul className="space-y-2 text-sm">
            {byPayment.map(([k, v]) => <li key={k} className="flex justify-between"><span>{label(PAYMENT_METHODS, k)}</span><strong className="tabular-nums">{brl(v)}</strong></li>)}
            <li className="flex justify-between border-t border-gray-100 pt-2 font-semibold text-forest"><span>Total</span><span>{brl(byPayment.reduce((s, [, v]) => s + v, 0))}</span></li>
          </ul>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
function ExpensesTab({ fair, rows, onChanged }: { fair: Fair; rows: FairExpense[]; onChanged: () => void }) {
  const { toast, confirm } = useUI();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ category: 'taxa_participacao', description: '', amount: '', expense_date: fair.fair_date, payment_method: 'pix', is_paid: true, due_date: '' });
  const [busy, setBusy] = useState(false);
  const canEdit = fair.status === 'planejada' || fair.status === 'em_andamento';
  const active = rows.filter((r) => r.status === 'ativa');

  async function save() {
    const a = parseNum(f.amount);
    if (Number.isNaN(a) || a <= 0) return toast.warning('Informe o valor.');
    if (f.category === 'outros' && !f.description.trim()) return toast.warning('Descreva a despesa.');
    if (!f.is_paid && !f.due_date) return toast.warning('Informe o vencimento.');
    setBusy(true);
    try {
      await rpc('fair_expense_add', { p_fair: fair.id, p: { ...f, amount: a } });
      toast.success('Despesa registrada e lançada no financeiro.');
      setOpen(false);
      onChanged();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }
  async function cancel(e: FairExpense) {
    const r = await confirm({ title: 'Cancelar despesa', reason: { label: 'Motivo', required: true }, danger: true, confirmLabel: 'Cancelar despesa' });
    if (r === null) return;
    try { await rpc('fair_expense_cancel', { p_id: e.id, p_reason: r }); toast.success('Despesa cancelada.'); onChanged(); } catch (err) { toast.error(err); }
  }

  return (
    <Card padded={false} title="Despesas da feira" subtitle={`Previsto: ${brl(fair.expected_expenses)} · Realizado: ${brl(active.reduce((s, r) => s + Number(r.amount), 0))}`}
      actions={canEdit && <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => { setF({ category: 'taxa_participacao', description: '', amount: '', expense_date: fair.fair_date, payment_method: 'pix', is_paid: true, due_date: '' }); setOpen(true); }}>Nova despesa</Button>}>
      <DataTable rows={rows} rowKey={(r) => r.id} empty="Nenhuma despesa registrada." rowClassName={(r) => (r.status === 'cancelada' ? 'opacity-40 line-through' : '')}
        columns={[
          { key: 'c', header: 'Categoria', render: (r) => <span className="font-medium">{label(FAIR_EXPENSE_CATEGORIES, r.category)}</span> },
          { key: 'd', header: 'Descrição', hideOnMobile: true, render: (r) => r.description ?? '—' },
          { key: 'dt', header: 'Data', render: (r) => fmtDate(r.expense_date) },
          { key: 'p', header: 'Pagamento', hideOnMobile: true, render: (r) => <span className="text-xs">{label(PAYMENT_METHODS, r.payment_method)} {!r.is_paid && <Badge tone="amber">a pagar</Badge>}</span> },
          { key: 'v', header: 'Valor', align: 'right', render: (r) => <span className="font-semibold">{brl(r.amount)}</span> },
          { key: 'a', header: '', align: 'right', render: (r) => canEdit && r.status === 'ativa' ? <Button size="icon" variant="ghost" onClick={() => cancel(r)} title="Cancelar"><Ban className="h-4 w-4 text-red-500" /></Button> : null },
        ]} />
      <Modal open={open} onClose={() => setOpen(false)} title="Nova despesa da feira" size="md"
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button onClick={save} loading={busy}>Registrar</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Categoria *" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} options={FAIR_EXPENSE_CATEGORIES} />
          <NumberInput label="Valor (R$) *" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} autoFocus />
          <Input label={f.category === 'outros' ? 'Descrição *' : 'Descrição'} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} wrapClassName="sm:col-span-2" />
          <Input label="Data" type="date" value={f.expense_date} onChange={(e) => setF({ ...f, expense_date: e.target.value })} />
          <Select label="Forma de pagamento" value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })} options={PAYMENT_METHODS} />
          <Checkbox label="Já foi paga" checked={f.is_paid} onChange={(v) => setF({ ...f, is_paid: v, due_date: v ? '' : f.due_date || todaySP() })} />
          {!f.is_paid && <Input label="Vencimento *" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />}
        </div>
      </Modal>
    </Card>
  );
}

// ---------------------------------------------------------------------------
function ClosingTab({ fair, fps, soldBy, onChanged }: { fair: Fair; fps: FairProduct[]; soldBy: Map<string, number>; onChanged: () => void }) {
  const { toast, confirm } = useUI();
  const [vals, setVals] = useState<Record<string, { ret: string; lost: string; dmg: string }>>({});
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const closed = fair.status === 'encerrada';

  useEffect(() => {
    if (closed) return;
    setVals(Object.fromEntries(fps.map((fp) => [fp.id, { ret: toInput(Math.max(0, fp.dispatched_qty - (soldBy.get(fp.product_id) ?? 0))), lost: '0', dmg: '0' }])));
  }, [fps, soldBy, closed]);

  const rows = fps.map((fp) => {
    const sold = soldBy.get(fp.product_id) ?? 0;
    const v = vals[fp.id];
    const ret = closed ? fp.qty_returned : parseNum(v?.ret || '0');
    const lost = closed ? fp.qty_lost : parseNum(v?.lost || '0');
    const dmg = closed ? fp.qty_damaged : parseNum(v?.dmg || '0');
    const diff = round2(fp.dispatched_qty - sold - (ret || 0) - (lost || 0) - (dmg || 0));
    return { fp, sold, ret, lost, dmg, diff, invalid: [ret, lost, dmg].some((x) => Number.isNaN(x) || x < 0) };
  });
  const problems = rows.filter((r) => r.diff !== 0 || r.invalid);
  const pending = fps.some((fp) => fp.qty_sent !== fp.dispatched_qty);

  async function close() {
    if (problems.length) return toast.warning('Corrija as diferenças antes de encerrar.');
    const ok = await confirm({
      title: 'Encerrar feira definitivamente',
      message: (
        <div className="space-y-2">
          <p>Ao encerrar:</p>
          <ul className="list-disc pl-5 text-sm">
            <li>{num(rows.reduce((s, r) => s + r.ret, 0))} unidade(s) devolvidas voltam ao estoque central;</li>
            <li>{num(rows.reduce((s, r) => s + r.lost + r.dmg, 0))} unidade(s) perdidas/danificadas são registradas como desperdício;</li>
            <li>o resultado é gravado e <strong>não poderá mais ser alterado</strong>.</li>
          </ul>
        </div>
      ),
      confirmLabel: 'Encerrar feira',
      danger: true,
    });
    if (ok === null) return;
    setBusy(true);
    try {
      await rpc('fair_close', { p_fair: fair.id, p_items: rows.map((r) => ({ id: r.fp.id, qty_returned: r.ret, qty_lost: r.lost, qty_damaged: r.dmg })) });
      toast.success('Feira encerrada. Estoque e resultado atualizados.');
      onChanged();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }

  const cell = (id: string, k: 'ret' | 'lost' | 'dmg', value: number) => closed ? <span className="tabular-nums">{num(value)}</span> : (
    <input inputMode="decimal" className="h-8 w-20 rounded-md border border-gray-300 px-2 text-right text-sm" value={vals[id]?.[k] ?? ''}
      onChange={(e) => setVals({ ...vals, [id]: { ...vals[id], [k]: e.target.value } })} />
  );

  return (
    <Card padded={false} title={closed ? 'Conferência final' : 'Controle de retorno'} subtitle="Levado = vendido + devolvido + perdido + danificado">
      {fair.status === 'planejada' && <p className="p-4 text-sm text-amber-800">A feira ainda não teve saída confirmada.</p>}
      <DataTable rows={rows} rowKey={(r) => r.fp.id} empty="Nenhum produto na feira."
        columns={[
          { key: 'p', header: 'Produto', render: (r) => <span className="font-medium">{r.fp.products?.name}</span> },
          { key: 'l', header: 'Levado', align: 'right', render: (r) => num(r.fp.dispatched_qty) },
          { key: 'v', header: 'Vendido', align: 'right', render: (r) => <span className="text-emerald-700">{num(r.sold)}</span> },
          { key: 'r', header: 'Devolvido', align: 'right', render: (r) => cell(r.fp.id, 'ret', r.ret) },
          { key: 'pe', header: 'Perdido', align: 'right', render: (r) => cell(r.fp.id, 'lost', r.lost) },
          { key: 'd', header: 'Danificado', align: 'right', render: (r) => cell(r.fp.id, 'dmg', r.dmg) },
          {
            key: 'x', header: 'Conferência', align: 'right',
            render: (r) => r.invalid ? <Badge tone="red">inválido</Badge> : r.diff === 0 ? <Badge tone="green"><CheckCircle2 className="h-3 w-3" />ok</Badge> : <Badge tone="red">{r.diff > 0 ? `faltam ${num(r.diff)}` : `sobram ${num(-r.diff)}`}</Badge>,
          },
        ]} />
      {fair.status === 'em_andamento' && (
        <div className="flex flex-col gap-3 border-t border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            {pending && <p className="text-sm text-amber-700">Há alterações de quantidade sem saída confirmada (aba Produtos).</p>}
            <Checkbox label="Conferi todas as quantidades fisicamente" checked={checked} onChange={setChecked} />
          </div>
          <Button variant="secondary" icon={<Lock className="h-4 w-4" />} disabled={!checked || problems.length > 0 || pending || fps.length === 0} loading={busy} onClick={close}>
            Encerrar feira
          </Button>
        </div>
      )}
    </Card>
  );
}
