import { useEffect, useMemo, useState } from 'react';
import { useUrlAction } from '@/hooks/useUrlAction';
import { Plus, Play, CheckCircle2, Ban, Trash2, ChevronLeft, ChevronRight, AlertTriangle, Factory } from 'lucide-react';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Product, ProductionOrder, ProductionItem, RecipeItem } from '@/lib/types';
import { addDays, brl, fmtDate, num, parseNum, todaySP, toInput } from '@/lib/format';
import { periodRange } from '@/lib/periods';
import { useFetch } from '@/hooks/useFetch';
import { useProducts } from '@/hooks/useLookups';
import { useUI } from '@/contexts/UIContext';
import { Card, StatusBadge, StatCard } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, NumberInput, Select, Textarea } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { EmptyState, PageHeader, PeriodFilter, Spinner, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';
import { RecipesTab, useRecipes } from './RecipesTab';

type Tab = 'planejamento' | 'fichas' | 'historico';

export default function ProducaoPage() {
  const [tab, setTab] = useState<Tab>('planejamento');
  const [newRequest, setNewRequest] = useState(0);
  useUrlAction({ acao: () => { setTab('planejamento'); setNewRequest((n) => n + 1); }, aba: (v) => setTab(v as Tab) });
  const products = useProducts();
  return (
    <div>
      <PageHeader title="Produção" subtitle="Planejamento diário, fichas técnicas e histórico" />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'planejamento', label: 'Planejamento do dia' },
        { value: 'fichas', label: 'Fichas técnicas' },
        { value: 'historico', label: 'Histórico' },
      ]} />
      {tab === 'planejamento' && <PlanningTab products={products.data ?? []} onStockChanged={products.reload} newRequest={newRequest} />}
      {tab === 'fichas' && <RecipesTab products={products.data ?? []} onProductsChanged={products.reload} />}
      {tab === 'historico' && <HistoryTab />}
    </div>
  );
}

const ORDER_SELECT = '*, production_items(*, products(name, unit), recipes(name, yield_qty))';

function PlanningTab({ products, onStockChanged, newRequest = 0 }: { products: Product[]; onStockChanged: () => void; newRequest?: number }) {
  const { toast, confirm } = useUI();
  const [date, setDate] = useState(todaySP());
  const [newOpen, setNewOpen] = useState(false);
  useEffect(() => { if (newRequest > 0) setNewOpen(true); }, [newRequest]);
  const [registering, setRegistering] = useState<ProductionOrder | null>(null);
  const recipeItems = useFetch(async () => must(await supabase.from('recipe_items').select('*')) as RecipeItem[], []);
  const orders = useFetch(async () =>
    must(await supabase.from('production_orders').select(ORDER_SELECT).eq('production_date', date).order('order_number')) as ProductionOrder[], [date]);

  const items = (orders.data ?? []).filter((o) => o.status !== 'cancelado').flatMap((o) => o.production_items ?? []);
  const planned = items.reduce((s, i) => s + Number(i.planned_qty), 0);
  const produced = items.reduce((s, i) => s + Number(i.produced_qty), 0);
  const cost = items.reduce((s, i) => s + Number(i.total_cost), 0);

  async function start(o: ProductionOrder) {
    const { error } = await supabase.from('production_orders').update({ status: 'em_producao', started_at: new Date().toISOString() }).eq('id', o.id);
    if (error) return toast.error(error);
    toast.success('Produção iniciada.');
    orders.reload();
  }
  async function cancel(o: ProductionOrder) {
    const r = await confirm({ title: `Cancelar produção nº ${o.order_number}`, reason: { label: 'Motivo', required: true }, danger: true, confirmLabel: 'Cancelar produção' });
    if (r === null) return;
    try {
      await rpc('production_cancel', { p_order: o.id, p_reason: r });
      toast.success('Produção cancelada.');
      orders.reload();
    } catch (e) { toast.error(e); }
  }
  async function removeItem(o: ProductionOrder, it: ProductionItem) {
    const ok = await confirm({ title: 'Remover item do planejamento', message: `Remover ${it.products?.name} desta ordem?`, confirmLabel: 'Remover', danger: true });
    if (ok === null) return;
    const { error } = await supabase.from('production_items').delete().eq('id', it.id);
    if (error) return toast.error(error);
    if ((o.production_items ?? []).length <= 1) await rpc('production_cancel', { p_order: o.id, p_reason: 'Ordem sem itens' }).catch(() => undefined);
    orders.reload();
  }

  return (
    <div>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => setDate(addDays(date, -1))} title="Dia anterior"><ChevronLeft className="h-4 w-4" /></Button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-10 rounded-lg border border-gray-300 px-3 text-sm" />
          <Button variant="outline" size="icon" onClick={() => setDate(addDays(date, 1))} title="Próximo dia"><ChevronRight className="h-4 w-4" /></Button>
          {date !== todaySP() && <Button variant="ghost" size="sm" onClick={() => setDate(todaySP())}>Hoje</Button>}
        </div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setNewOpen(true)}>Planejar produção</Button>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Quantidade planejada" value={num(planned)} icon={Factory} tone="forest" />
        <StatCard label="Produzida" value={num(produced)} icon={CheckCircle2} tone="green" />
        <StatCard label="Pendente" value={num(Math.max(0, planned - produced))} icon={AlertTriangle} tone={planned - produced > 0 ? 'amber' : 'green'} />
        <StatCard label="Custo de produção" value={brl(cost)} highlight />
      </div>

      {orders.loading ? <Spinner /> : (orders.data ?? []).length === 0 ? (
        <EmptyState icon={<Factory className="h-10 w-10" />} title={`Nada planejado para ${fmtDate(date)}`} description="Planeje a produção do dia a partir das fichas técnicas." />
      ) : (
        <div className="space-y-4">
          {(orders.data ?? []).map((o) => (
            <Card key={o.id} padded={false}
              title={<span className="flex items-center gap-2">Produção nº {o.order_number} <StatusBadge status={o.status} /></span>}
              subtitle={[o.responsible && `Responsável: ${o.responsible}`, o.notes, o.cancel_reason && `Cancelada: ${o.cancel_reason}`].filter(Boolean).join(' · ') || undefined}
              actions={
                <>
                  {o.status === 'planejado' && <Button size="sm" variant="outline" icon={<Play className="h-3.5 w-3.5" />} onClick={() => start(o)}>Iniciar</Button>}
                  {(o.status === 'planejado' || o.status === 'em_producao') && (
                    <>
                      <Button size="sm" icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => setRegistering(o)}>Registrar produção</Button>
                      <Button size="sm" variant="ghost" icon={<Ban className="h-3.5 w-3.5" />} onClick={() => cancel(o)}>Cancelar</Button>
                    </>
                  )}
                </>
              }>
              <DataTable
                rows={o.production_items ?? []}
                rowKey={(i) => i.id}
                columns={[
                  { key: 'p', header: 'Produto', render: (i) => <div><p className="font-medium">{i.products?.name}</p><p className="text-xs text-gray-500">{i.recipes?.name}</p></div> },
                  { key: 'pl', header: 'Planejado', align: 'right', render: (i) => `${num(i.planned_qty)} ${i.products?.unit}` },
                  { key: 'pr', header: 'Produzido', align: 'right', render: (i) => <span className="font-semibold text-emerald-700">{num(i.produced_qty)}</span> },
                  { key: 'pe', header: 'Pendente', align: 'right', render: (i) => { const p = i.planned_qty - i.produced_qty; return <span className={p > 0 ? 'text-amber-700' : 'text-gray-400'}>{num(Math.max(0, p))}</span>; } },
                  { key: 'c', header: 'Custo/unid.', align: 'right', hideOnMobile: true, render: (i) => (i.produced_qty > 0 ? brl(i.unit_cost) : '—') },
                  {
                    key: 'a', header: '', align: 'right',
                    render: (i) => o.status === 'planejado' && i.produced_qty === 0 ? (
                      <Button size="icon" variant="ghost" title="Remover" onClick={() => removeItem(o, i)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                    ) : null,
                  },
                ]}
              />
            </Card>
          ))}
        </div>
      )}

      <NewOrderModal open={newOpen} onClose={() => setNewOpen(false)} date={date} products={products} recipeItems={recipeItems.data ?? []} onSaved={orders.reload} />
      <RegisterModal order={registering} onClose={() => setRegistering(null)} products={products} recipeItems={recipeItems.data ?? []}
        onDone={() => { orders.reload(); onStockChanged(); }} />
    </div>
  );
}

function needsFor(recipeItems: RecipeItem[], recipeId: string, yieldQty: number, qty: number) {
  return recipeItems.filter((r) => r.recipe_id === recipeId).map((r) => ({ ingredient_id: r.ingredient_id, need: (r.quantity * qty) / yieldQty }));
}

function IngredientCheck({ needs, products }: { needs: Map<string, number>; products: Product[] }) {
  if (needs.size === 0) return null;
  const list = [...needs.entries()].map(([id, need]) => ({ p: products.find((x) => x.id === id), need }));
  const missing = list.filter((x) => x.p && x.p.current_qty < x.need);
  return (
    <div className={`rounded-xl border p-3 text-sm ${missing.length ? 'border-amber-200 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}>
      <p className="mb-2 font-medium">{missing.length ? `Atenção: ${missing.length} ingrediente(s) com estoque insuficiente` : 'Ingredientes disponíveis em estoque'}</p>
      <ul className="grid gap-1 text-xs sm:grid-cols-2">
        {list.map(({ p, need }) => p && (
          <li key={p.id} className={p.current_qty < need ? 'font-semibold text-red-700' : 'text-gray-700'}>
            {p.name}: precisa {num(need)} {p.unit} · tem {num(p.current_qty)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function NewOrderModal({ open, onClose, date, products, recipeItems, onSaved }: {
  open: boolean; onClose: () => void; date: string; products: Product[]; recipeItems: RecipeItem[]; onSaved: () => void;
}) {
  const { toast } = useUI();
  const recipes = useRecipes();
  const [d, setD] = useState(date);
  const [responsible, setResponsible] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<{ key: string; recipe_id: string; qty: string }[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) { setD(date); setResponsible(''); setNotes(''); setRows([{ key: crypto.randomUUID(), recipe_id: '', qty: '' }]); recipes.reload(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, date]);

  const active = (recipes.data ?? []).filter((r) => r.active);
  const needs = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => {
      const rc = active.find((x) => x.id === r.recipe_id); const q = parseNum(r.qty);
      if (!rc || Number.isNaN(q) || q <= 0) return;
      needsFor(recipeItems, rc.id, rc.yield_qty, q).forEach((n) => m.set(n.ingredient_id, (m.get(n.ingredient_id) ?? 0) + n.need));
    });
    return m;
  }, [rows, active, recipeItems]);

  async function save() {
    const valid = rows.filter((r) => r.recipe_id);
    if (!d) return toast.warning('Informe a data.');
    if (!valid.length) return toast.warning('Selecione ao menos uma receita.');
    if (valid.some((r) => Number.isNaN(parseNum(r.qty)) || parseNum(r.qty) <= 0)) return toast.warning('Informe quantidades válidas.');
    setBusy(true);
    try {
      const o = must(await supabase.from('production_orders').insert({ production_date: d, responsible: responsible.trim() || null, notes: notes.trim() || null }).select().single()) as ProductionOrder;
      must(await supabase.from('production_items').insert(valid.map((r) => ({
        order_id: o.id, recipe_id: r.recipe_id, product_id: active.find((x) => x.id === r.recipe_id)!.product_id, planned_qty: parseNum(r.qty),
      }))).select());
      toast.success('Produção planejada.');
      onSaved();
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="Planejar produção" size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar planejamento</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Data *" type="date" value={d} onChange={(e) => setD(e.target.value)} />
          <Input label="Responsável" value={responsible} onChange={(e) => setResponsible(e.target.value)} />
        </div>
        {active.length === 0 && !recipes.loading && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">Cadastre fichas técnicas antes de planejar a produção.</p>}
        <div className="space-y-3">
          {rows.map((r) => {
            const rc = active.find((x) => x.id === r.recipe_id);
            return (
              <div key={r.key} className="grid gap-3 sm:grid-cols-[1fr_150px_40px] sm:items-end">
                <Select label="Receita" value={r.recipe_id} placeholder="Selecione..." options={active.map((x) => ({ value: x.id, label: `${x.name} (${x.products?.name})` }))}
                  onChange={(e) => { const rr = active.find((x) => x.id === e.target.value); setRows(rows.map((x) => (x.key === r.key ? { ...x, recipe_id: e.target.value, qty: x.qty || toInput(rr?.yield_qty) } : x))); }} />
                <NumberInput label="Quantidade" value={r.qty} onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, qty: e.target.value } : x)))} suffix={rc?.products?.unit} />
                <Button size="icon" variant="ghost" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Trash2 className="h-4 w-4 text-red-500" /></Button>
              </div>
            );
          })}
          <Button size="sm" variant="subtle" icon={<Plus className="h-4 w-4" />} onClick={() => setRows([...rows, { key: crypto.randomUUID(), recipe_id: '', qty: '' }])}>Adicionar produto</Button>
        </div>
        <IngredientCheck needs={needs} products={products} />
        <Textarea label="Observações" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
      </div>
    </Modal>
  );
}

function RegisterModal({ order, onClose, products, recipeItems, onDone }: {
  order: ProductionOrder | null; onClose: () => void; products: Product[]; recipeItems: RecipeItem[]; onDone: () => void;
}) {
  const { toast, withStock, confirm } = useUI();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [finalize, setFinalize] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!order) return;
    setFinalize(true);
    setQty(Object.fromEntries((order.production_items ?? []).map((i) => [i.id, toInput(Math.max(0, i.planned_qty - i.produced_qty))])));
  }, [order]);

  const needs = useMemo(() => {
    const m = new Map<string, number>();
    (order?.production_items ?? []).forEach((i) => {
      const q = parseNum(qty[i.id] ?? '');
      if (Number.isNaN(q) || q <= 0 || !i.recipes) return;
      needsFor(recipeItems, i.recipe_id, i.recipes.yield_qty, q).forEach((n) => m.set(n.ingredient_id, (m.get(n.ingredient_id) ?? 0) + n.need));
    });
    return m;
  }, [order, qty, recipeItems]);

  if (!order) return null;

  async function submit() {
    const list = (order!.production_items ?? []).map((i) => ({ item_id: i.id, produced_qty: parseNum(qty[i.id] || '0') }));
    if (list.some((x) => Number.isNaN(x.produced_qty) || x.produced_qty < 0)) return toast.warning('Quantidades inválidas.');
    const any = list.some((x) => x.produced_qty > 0);
    if (!any && !finalize) return toast.warning('Informe a quantidade produzida.');
    const ok = await confirm({
      title: finalize ? 'Concluir produção' : 'Registrar produção parcial',
      message: 'Os ingredientes serão baixados do estoque conforme a ficha técnica e os produtos acabados serão adicionados ao estoque.',
      confirmLabel: finalize ? 'Concluir' : 'Registrar',
    });
    if (ok === null) return;
    setBusy(true);
    try {
      const r = await withStock((allow) => rpc('production_register', { p_order: order!.id, p_items: list.filter((x) => x.produced_qty > 0), p_finalize: finalize, p_allow_negative: allow }));
      if (r === undefined) return;
      toast.success(finalize ? 'Produção concluída. Estoque atualizado.' : 'Produção parcial registrada.');
      onDone();
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title={`Registrar produção nº ${order.order_number}`} subtitle={fmtDate(order.production_date)} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={submit} loading={busy}>{finalize ? 'Concluir produção' : 'Registrar parcial'}</Button></>}>
      <div className="space-y-4">
        {(order.production_items ?? []).map((i) => (
          <div key={i.id} className="grid items-end gap-3 rounded-xl border border-gray-100 p-3 sm:grid-cols-[1fr_180px]">
            <div>
              <p className="font-medium">{i.products?.name}</p>
              <p className="text-xs text-gray-500">Planejado {num(i.planned_qty)} · já produzido {num(i.produced_qty)} · pendente {num(Math.max(0, i.planned_qty - i.produced_qty))} {i.products?.unit}</p>
            </div>
            <NumberInput label="Produzido agora" value={qty[i.id] ?? ''} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} suffix={i.products?.unit} />
          </div>
        ))}
        <IngredientCheck needs={needs} products={products} />
        <Checkbox label="Concluir a ordem de produção" hint="Desmarque para registrar uma produção parcial e continuar depois." checked={finalize} onChange={setFinalize} />
      </div>
    </Modal>
  );
}

interface ProdRow { product_id: string; product_name: string; unit: string; orders: number; planned: number; produced: number; total_cost: number; avg_unit_cost: number | null }

function HistoryTab() {
  const [period, setPeriod] = useState(periodRange('mes'));
  const summary = useFetch(() => rpc<ProdRow[]>('rpt_production', { p_start: period.start, p_end: period.end }), [period.start, period.end]);
  const orders = useFetch(async () =>
    must(await supabase.from('production_orders').select(ORDER_SELECT).gte('production_date', period.start).lte('production_date', period.end)
      .order('production_date', { ascending: false })) as ProductionOrder[], [period.start, period.end]);

  return (
    <div className="space-y-5">
      <PeriodFilter value={period} onChange={setPeriod} />
      <Card title="Produção por produto" padded={false}>
        <DataTable rows={summary.data} loading={summary.loading} error={summary.error} rowKey={(r) => r.product_id} empty="Nenhuma produção no período."
          columns={[
            { key: 'p', header: 'Produto', render: (r) => <span className="font-medium">{r.product_name}</span> },
            { key: 'o', header: 'Ordens', align: 'right', hideOnMobile: true, render: (r) => r.orders },
            { key: 'pl', header: 'Planejado', align: 'right', hideOnMobile: true, render: (r) => `${num(r.planned)} ${r.unit}` },
            { key: 'pr', header: 'Produzido', align: 'right', render: (r) => `${num(r.produced)} ${r.unit}` },
            { key: 'c', header: 'Custo total', align: 'right', render: (r) => brl(r.total_cost) },
            { key: 'u', header: 'Custo médio/unid.', align: 'right', render: (r) => brl(r.avg_unit_cost) },
          ]} />
      </Card>
      <Card title="Ordens de produção" padded={false}>
        <DataTable rows={orders.data} loading={orders.loading} rowKey={(o) => o.id} empty="Nenhuma ordem no período."
          columns={[
            { key: 'n', header: 'Nº', render: (o) => `#${o.order_number}` },
            { key: 'd', header: 'Data', render: (o) => fmtDate(o.production_date) },
            { key: 'i', header: 'Itens', render: (o) => <span className="text-xs">{(o.production_items ?? []).map((i) => `${i.products?.name} (${num(i.produced_qty)}/${num(i.planned_qty)})`).join(', ')}</span> },
            { key: 'r', header: 'Responsável', hideOnMobile: true, render: (o) => o.responsible ?? '—' },
            { key: 'c', header: 'Custo', align: 'right', render: (o) => brl((o.production_items ?? []).reduce((s, i) => s + Number(i.total_cost), 0)) },
            { key: 's', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
          ]} />
      </Card>
    </div>
  );
}
