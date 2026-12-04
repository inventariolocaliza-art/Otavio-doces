import { useMemo, useState } from 'react';
import { useUrlAction } from '@/hooks/useUrlAction';
import { Plus, Wallet, AlertCircle, CalendarClock, HandCoins, CheckCircle2, Pencil, Ban, Paperclip, Lock } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { rpc, supabase, must } from '@/lib/supabase';
import type { FinancialCategory, FinancialTransaction } from '@/lib/types';
import { PAYMENT_METHODS, label } from '@/lib/constants';
import { brl, daysUntil, fmtDate, fmtMonth, todaySP } from '@/lib/format';
import { periodRange } from '@/lib/periods';
import { openDoc } from '@/lib/storage';
import { useFetch } from '@/hooks/useFetch';
import { useFinancialCategories } from '@/hooks/useLookups';
import { useUI } from '@/contexts/UIContext';
import { Badge, Card, StatCard, StatusBadge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Select } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { PageHeader, PeriodFilter, SearchInput, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';
import { COLOR_EXPENSE, COLOR_PROFIT, COLOR_REVENUE, ChartTooltip, compactBRL } from '@/components/charts';
import { SettleModal, TransactionForm } from './TransactionDialogs';

type Tab = 'lancamentos' | 'pagar' | 'receber' | 'fluxo' | 'resultado' | 'categorias';

const SOURCE_LABEL: Record<string, string> = {
  manual: 'Manual', compra: 'Compra', venda: 'Venda', feira_despesa: 'Feira', folha: 'Folha', devolucao: 'Devolução',
};

interface Dash { balance: number; payables_overdue: number; payables_overdue_count: number; payables_soon: number; payables_soon_count: number; receivables_pending: number; receivables_pending_count: number; receivables_overdue: number }

export default function FinanceiroPage() {
  const [tab, setTab] = useState<Tab>('lancamentos');
  const cats = useFinancialCategories();
  const today = todaySP();
  const dash = useFetch(() => rpc<Dash>('dashboard', { p_start: today, p_end: today }), [tab]);
  const [newOpen, setNewOpen] = useState(false);
  useUrlAction({ acao: () => setNewOpen(true), aba: (v) => setTab(v as Tab) });
  const [refresh, setRefresh] = useState(0);
  const bump = () => { setRefresh((x) => x + 1); dash.reload(); };
  const d = dash.data;

  return (
    <div>
      <PageHeader title="Financeiro" subtitle="Receitas, despesas, contas, fluxo de caixa e resultado"
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setNewOpen(true)}>Novo lançamento</Button>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Saldo disponível" value={brl(d?.balance)} icon={Wallet} highlight hint="Tudo que entrou − tudo que saiu" />
        <StatCard label="Contas vencidas" value={brl(d?.payables_overdue)} icon={AlertCircle} tone={d?.payables_overdue ? 'red' : 'green'}
          hint={`${d?.payables_overdue_count ?? 0} conta(s) a pagar em atraso`} onClick={() => setTab('pagar')} />
        <StatCard label="Vencem em 7 dias" value={brl(d?.payables_soon)} icon={CalendarClock} tone="amber" hint={`${d?.payables_soon_count ?? 0} conta(s)`} onClick={() => setTab('pagar')} />
        <StatCard label="A receber" value={brl(d?.receivables_pending)} icon={HandCoins} tone="blue"
          hint={d?.receivables_overdue ? `${brl(d.receivables_overdue)} em atraso` : `${d?.receivables_pending_count ?? 0} lançamento(s)`} onClick={() => setTab('receber')} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'lancamentos', label: 'Lançamentos' },
        { value: 'pagar', label: 'Contas a pagar', count: d?.payables_overdue_count },
        { value: 'receber', label: 'Contas a receber' },
        { value: 'fluxo', label: 'Fluxo de caixa' },
        { value: 'resultado', label: 'Resultado (DRE)' },
        { value: 'categorias', label: 'Categorias' },
      ]} />
      {tab === 'lancamentos' && <TransactionsTab categories={cats.data ?? []} refresh={refresh} onChanged={bump} />}
      {tab === 'pagar' && <OpenTab type="despesa" categories={cats.data ?? []} refresh={refresh} onChanged={bump} />}
      {tab === 'receber' && <OpenTab type="receita" categories={cats.data ?? []} refresh={refresh} onChanged={bump} />}
      {tab === 'fluxo' && <CashFlowTab />}
      {tab === 'resultado' && <ResultTab />}
      {tab === 'categorias' && <CategoriesTab cats={cats.data ?? []} reload={cats.reload} />}
      <TransactionForm open={newOpen} onClose={() => setNewOpen(false)} onSaved={bump} categories={cats.data ?? []} />
    </div>
  );
}

function useTxActions(onChanged: () => void) {
  const { toast, confirm } = useUI();
  return async function cancel(t: FinancialTransaction) {
    const r = await confirm({ title: 'Cancelar lançamento', message: `${t.description} — ${brl(t.amount)}. O lançamento não é excluído: fica cancelado no histórico.`,
      reason: { label: 'Motivo do cancelamento', required: true }, danger: true, confirmLabel: 'Cancelar lançamento' });
    if (r === null) return;
    try { await rpc('fin_cancel', { p_id: t.id, p_reason: r }); toast.success('Lançamento cancelado.'); onChanged(); } catch (e) { toast.error(e); }
  };
}

function txColumns(onSettle: (t: FinancialTransaction) => void, onEdit: (t: FinancialTransaction) => void, onCancel: (t: FinancialTransaction) => void, showDue = false) {
  const toast = (e: unknown) => console.error(e);
  return [
    { key: 'd', header: showDue ? 'Vencimento' : 'Data', render: (t: FinancialTransaction) => {
      if (!showDue) return fmtDate(t.competence_date);
      const dd = t.due_date ? daysUntil(t.due_date) : 0;
      return <span className={dd < 0 ? 'font-semibold text-red-600' : dd <= 7 ? 'text-amber-700' : ''}>{fmtDate(t.due_date)}{dd < 0 && <span className="block text-[10px]">{-dd} dia(s) em atraso</span>}</span>;
    } },
    { key: 'ds', header: 'Descrição', render: (t: FinancialTransaction) => (
      <div className="min-w-[180px]"><p className="font-medium">{t.is_confidential && <Lock className="mr-1 inline h-3 w-3 text-gold-600" />}{t.description}</p>
        <p className="text-xs text-gray-500">{t.financial_categories?.name}{t.counterparty ? ` · ${t.counterparty}` : ''}</p></div>
    ) },
    { key: 'o', header: 'Origem', hideOnMobile: true, render: (t: FinancialTransaction) => <Badge tone={t.source_type === 'manual' ? 'neutral' : 'gold'}>{SOURCE_LABEL[t.source_type]}</Badge> },
    { key: 'v', header: 'Valor', align: 'right' as const, render: (t: FinancialTransaction) => (
      <span className={`whitespace-nowrap tabular-nums font-semibold ${t.type === 'receita' ? 'text-emerald-700' : 'text-red-600'}`}>{t.type === 'receita' ? '+' : '−'} {brl(t.amount)}</span>
    ) },
    { key: 's', header: 'Situação', render: (t: FinancialTransaction) => (
      <div><StatusBadge status={t.status} />{t.status === 'pago' && <p className="mt-0.5 text-[10px] text-gray-500">{fmtDate(t.paid_at)} · {label(PAYMENT_METHODS, t.payment_method)}</p>}</div>
    ) },
    { key: 'a', header: '', align: 'right' as const, render: (t: FinancialTransaction) => (
      <div className="flex justify-end gap-1">
        {t.status === 'pendente' && <Button size="sm" variant="subtle" icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => onSettle(t)}>{t.type === 'receita' ? 'Receber' : 'Pagar'}</Button>}
        {t.attachment_path && <Button size="icon" variant="ghost" title="Comprovante" onClick={() => openDoc(t.attachment_path!).catch(toast)}><Paperclip className="h-4 w-4" /></Button>}
        {t.status !== 'cancelado' && <Button size="icon" variant="ghost" title="Editar" onClick={() => onEdit(t)}><Pencil className="h-4 w-4" /></Button>}
        {t.status !== 'cancelado' && t.source_type === 'manual' && <Button size="icon" variant="ghost" title="Cancelar" onClick={() => onCancel(t)}><Ban className="h-4 w-4 text-red-500" /></Button>}
      </div>
    ) },
  ];
}

function TransactionsTab({ categories, refresh, onChanged }: { categories: FinancialCategory[]; refresh: number; onChanged: () => void }) {
  const [period, setPeriod] = useState(periodRange('mes'));
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [cat, setCat] = useState('');
  const [search, setSearch] = useState('');
  const [settle, setSettle] = useState<FinancialTransaction | null>(null);
  const [edit, setEdit] = useState<FinancialTransaction | null>(null);
  const cancel = useTxActions(onChanged);
  const txs = useFetch(async () => {
    let q = supabase.from('financial_transactions').select('*, financial_categories(name)').gte('competence_date', period.start).lte('competence_date', period.end)
      .order('competence_date', { ascending: false }).order('created_at', { ascending: false }).limit(5000);
    if (type) q = q.eq('type', type);
    if (status) q = q.eq('status', status);
    if (cat) q = q.eq('category_id', cat);
    return must(await q) as FinancialTransaction[];
  }, [period.start, period.end, type, status, cat, refresh]);

  const rows = useMemo(() => (txs.data ?? []).filter((t) => !search || t.description.toLowerCase().includes(search.toLowerCase()) || (t.counterparty ?? '').toLowerCase().includes(search.toLowerCase())), [txs.data, search]);
  const valid = rows.filter((t) => t.status !== 'cancelado');
  const inc = valid.filter((t) => t.type === 'receita').reduce((s, t) => s + Number(t.amount), 0);
  const exp = valid.filter((t) => t.type === 'despesa').reduce((s, t) => s + Number(t.amount), 0);

  return (
    <Card padded={false}>
      <div className="flex flex-col gap-3 border-b border-gray-100 p-4">
        <PeriodFilter value={period} onChange={setPeriod} />
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <SearchInput value={search} onChange={setSearch} placeholder="Descrição ou favorecido..." />
          <Select value={type} onChange={(e) => setType(e.target.value)} placeholder="Receitas e despesas" options={[{ value: 'receita', label: 'Receitas' }, { value: 'despesa', label: 'Despesas' }]} />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Todas as situações" options={[{ value: 'pendente', label: 'Pendente' }, { value: 'pago', label: 'Pago / recebido' }, { value: 'cancelado', label: 'Cancelado' }]} />
          <Select value={cat} onChange={(e) => setCat(e.target.value)} placeholder="Todas as categorias" options={categories.map((c) => ({ value: c.id, label: `${c.name} (${c.type})` }))} />
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <span>Receitas: <strong className="text-emerald-700">{brl(inc)}</strong></span>
          <span>Despesas: <strong className="text-red-600">{brl(exp)}</strong></span>
          <span>Diferença: <strong className={inc - exp < 0 ? 'text-red-600' : 'text-forest'}>{brl(inc - exp)}</strong></span>
        </div>
      </div>
      <DataTable rows={rows} loading={txs.loading} error={txs.error} rowKey={(t) => t.id} empty="Nenhum lançamento no período."
        rowClassName={(t) => (t.status === 'cancelado' ? 'opacity-40' : '')}
        columns={txColumns(setSettle, setEdit, cancel)} />
      <SettleModal tx={settle} onClose={() => setSettle(null)} onDone={onChanged} />
      <TransactionForm open={!!edit} tx={edit} onClose={() => setEdit(null)} onSaved={onChanged} categories={categories} />
    </Card>
  );
}

function OpenTab({ type, categories, refresh, onChanged }: { type: 'receita' | 'despesa'; categories: FinancialCategory[]; refresh: number; onChanged: () => void }) {
  const [settle, setSettle] = useState<FinancialTransaction | null>(null);
  const [edit, setEdit] = useState<FinancialTransaction | null>(null);
  const cancel = useTxActions(onChanged);
  const txs = useFetch(async () => must(await supabase.from('financial_transactions').select('*, financial_categories(name)').eq('type', type).eq('status', 'pendente')
    .order('due_date', { ascending: true })) as FinancialTransaction[], [type, refresh]);
  const total = (txs.data ?? []).reduce((s, t) => s + Number(t.amount), 0);
  const overdue = (txs.data ?? []).filter((t) => t.due_date && daysUntil(t.due_date) < 0).reduce((s, t) => s + Number(t.amount), 0);
  return (
    <Card padded={false} title={type === 'despesa' ? 'Contas a pagar' : 'Contas a receber'}
      subtitle={<>Total em aberto: <strong>{brl(total)}</strong>{overdue > 0 && <> · <span className="text-red-600">vencido: {brl(overdue)}</span></>}</>}>
      <DataTable rows={txs.data} loading={txs.loading} error={txs.error} rowKey={(t) => t.id}
        empty={type === 'despesa' ? 'Nenhuma conta a pagar em aberto.' : 'Nenhum valor a receber em aberto.'}
        rowClassName={(t) => (t.due_date && daysUntil(t.due_date) < 0 ? 'bg-red-50/40' : '')}
        columns={txColumns(setSettle, setEdit, cancel, true)} />
      <SettleModal tx={settle} onClose={() => setSettle(null)} onDone={onChanged} />
      <TransactionForm open={!!edit} tx={edit} onClose={() => setEdit(null)} onSaved={onChanged} categories={categories} />
    </Card>
  );
}

interface CashRow { day: string; inflow: number; outflow: number; net: number; balance: number }
function CashFlowTab() {
  const [period, setPeriod] = useState(periodRange('mes'));
  const flow = useFetch(() => rpc<CashRow[]>('rpt_cash_flow', { p_start: period.start, p_end: period.end }), [period.start, period.end]);
  const rows = flow.data ?? [];
  const totIn = rows.reduce((s, r) => s + r.inflow, 0);
  const totOut = rows.reduce((s, r) => s + r.outflow, 0);
  return (
    <div className="space-y-5">
      <PeriodFilter value={period} onChange={setPeriod} options={['semana', 'mes', 'mes_anterior', 'ano', 'personalizado']} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Entradas" value={brl(totIn)} tone="green" />
        <StatCard label="Saídas" value={brl(totOut)} tone="red" />
        <StatCard label="Saldo ao final do período" value={brl(rows[rows.length - 1]?.balance ?? 0)} highlight />
      </div>
      <Card title="Fluxo de caixa diário" subtitle="Somente valores efetivamente pagos e recebidos">
        <div className="h-80">
          <ResponsiveContainer>
            <ComposedChart data={rows.map((r) => ({ ...r, label: fmtDate(r.day).slice(0, 5) }))}>
              <CartesianGrid strokeDasharray="4 6" vertical={false} stroke="rgba(41,59,49,0.08)" />
              <XAxis tickLine={false} axisLine={false} dataKey="label" />
              <YAxis tickLine={false} axisLine={false} tickFormatter={compactBRL} />
              <Tooltip content={<ChartTooltip />} />
              <Legend />
              <Bar dataKey="inflow" name="Entradas" fill={COLOR_REVENUE} radius={[6, 6, 6, 6]} />
              <Bar dataKey="outflow" name="Saídas" fill={COLOR_EXPENSE} radius={[6, 6, 6, 6]} />
              <ReferenceLine y={0} stroke="rgba(41,59,49,0.25)" />
              <Line dataKey="balance" name="Saldo acumulado" type="monotone" stroke={COLOR_PROFIT} strokeWidth={2.5} strokeDasharray="7 5" dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: COLOR_PROFIT }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <Card padded={false} title="Saldo diário">
        <DataTable rows={rows.filter((r) => r.inflow || r.outflow)} loading={flow.loading} error={flow.error} rowKey={(r) => r.day} empty="Sem movimentação de caixa no período."
          columns={[
            { key: 'd', header: 'Dia', render: (r) => fmtDate(r.day) },
            { key: 'i', header: 'Entradas', align: 'right', render: (r) => <span className="text-emerald-700">{brl(r.inflow)}</span> },
            { key: 'o', header: 'Saídas', align: 'right', render: (r) => <span className="text-red-600">{brl(r.outflow)}</span> },
            { key: 'n', header: 'Resultado do dia', align: 'right', render: (r) => brl(r.net) },
            { key: 'b', header: 'Saldo', align: 'right', render: (r) => <strong>{brl(r.balance)}</strong> },
          ]} />
      </Card>
    </div>
  );
}

export interface MonthRow { month: string; revenue: number; cmv: number; gross_profit: number; waste: number; opex: number; other_income: number; net_profit: number; purchases: number; received: number; paid: number }

function ResultTab() {
  const year = Number(todaySP().slice(0, 4));
  const [y, setY] = useState(year);
  const data = useFetch(() => rpc<MonthRow[]>('rpt_monthly', { p_start: `${y}-01-01`, p_end: `${y}-12-31` }), [y]);
  const rows = data.data ?? [];
  const sum = (k: keyof MonthRow) => rows.reduce((s, r) => s + Number(r[k]), 0);
  const lines: { k: keyof MonthRow; label: string; sign?: string; strong?: boolean }[] = [
    { k: 'revenue', label: 'Faturamento (vendas líquidas)', strong: true },
    { k: 'cmv', label: 'Custo dos produtos vendidos (CMV)', sign: '−' },
    { k: 'gross_profit', label: 'Lucro bruto', strong: true },
    { k: 'waste', label: 'Perdas e desperdícios', sign: '−' },
    { k: 'opex', label: 'Despesas operacionais', sign: '−' },
    { k: 'other_income', label: 'Outras receitas', sign: '+' },
    { k: 'net_profit', label: 'Lucro líquido estimado', strong: true },
  ];
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <Select value={String(y)} onChange={(e) => setY(Number(e.target.value))} options={[year, year - 1, year - 2, year - 3].map((v) => ({ value: String(v), label: String(v) }))} wrapClassName="w-32" />
        <p className="text-xs text-gray-500">Compras de estoque não entram como despesa aqui: o custo entra pelo CMV quando o produto é vendido (evita dupla contagem).</p>
      </div>
      <Card padded={false} title={`Demonstrativo de resultado — ${y}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr className="bg-cream/70 text-[11px] uppercase tracking-wide text-forest-400">
              <th className="sticky left-0 bg-cream px-4 py-2 text-left">Conta</th>
              {rows.map((r) => <th key={r.month} className="px-3 py-2 text-right">{fmtMonth(r.month)}</th>)}
              <th className="px-4 py-2 text-right">Total</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-50">
              {lines.map((l) => (
                <tr key={l.k} className={l.strong ? 'bg-gold-50/40 font-semibold text-forest' : ''}>
                  <td className="sticky left-0 whitespace-nowrap bg-white px-4 py-2">{l.sign && <span className="mr-1 text-gray-400">{l.sign}</span>}{l.label}</td>
                  {rows.map((r) => <td key={r.month} className={`px-3 py-2 text-right tabular-nums ${l.k === 'net_profit' && r.net_profit < 0 ? 'text-red-600' : ''}`}>{brl(r[l.k])}</td>)}
                  <td className={`px-4 py-2 text-right tabular-nums ${l.k === 'net_profit' && sum('net_profit') < 0 ? 'text-red-600' : ''}`}>{brl(sum(l.k))}</td>
                </tr>
              ))}
              <tr className="text-xs text-gray-500"><td className="sticky left-0 bg-white px-4 py-2">Compras de estoque (informativo)</td>
                {rows.map((r) => <td key={r.month} className="px-3 py-2 text-right tabular-nums">{brl(r.purchases)}</td>)}<td className="px-4 py-2 text-right">{brl(sum('purchases'))}</td></tr>
              <tr className="text-xs text-gray-500"><td className="sticky left-0 bg-white px-4 py-2">Recebido no caixa</td>
                {rows.map((r) => <td key={r.month} className="px-3 py-2 text-right tabular-nums">{brl(r.received)}</td>)}<td className="px-4 py-2 text-right">{brl(sum('received'))}</td></tr>
              <tr className="text-xs text-gray-500"><td className="sticky left-0 bg-white px-4 py-2">Pago no caixa</td>
                {rows.map((r) => <td key={r.month} className="px-3 py-2 text-right tabular-nums">{brl(r.paid)}</td>)}<td className="px-4 py-2 text-right">{brl(sum('paid'))}</td></tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function CategoriesTab({ cats, reload }: { cats: FinancialCategory[]; reload: () => void }) {
  const { toast } = useUI();
  const [edit, setEdit] = useState<FinancialCategory | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', type: 'despesa', in_result: true, active: true });
  const [busy, setBusy] = useState(false);

  function openForm(c: FinancialCategory | null) {
    setEdit(c);
    setF(c ? { name: c.name, type: c.type, in_result: c.in_result, active: c.active } : { name: '', type: 'despesa', in_result: true, active: true });
    setOpen(true);
  }
  async function save() {
    if (f.name.trim().length < 2) return toast.warning('Informe o nome.');
    setBusy(true);
    const payload = { name: f.name.trim(), type: f.type, in_result: f.in_result, active: f.active };
    const { error } = edit ? await supabase.from('financial_categories').update(payload).eq('id', edit.id) : await supabase.from('financial_categories').insert(payload);
    setBusy(false);
    if (error) return toast.error(error);
    toast.success('Categoria salva.');
    setOpen(false);
    reload();
  }
  return (
    <Card padded={false} title="Categorias financeiras" actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => openForm(null)}>Nova categoria</Button>}>
      <DataTable rows={cats} rowKey={(c) => c.id} rowClassName={(c) => (c.active ? '' : 'opacity-50')}
        columns={[
          { key: 'n', header: 'Categoria', render: (c) => <span className="font-medium">{c.name}</span> },
          { key: 't', header: 'Tipo', render: (c) => <Badge tone={c.type === 'receita' ? 'green' : 'red'}>{c.type === 'receita' ? 'Receita' : 'Despesa'}</Badge> },
          { key: 'r', header: 'Entra no resultado', render: (c) => (c.in_result ? 'Sim' : 'Não') },
          { key: 's', header: '', render: (c) => (c.is_system ? <Badge tone="gold">padrão do sistema</Badge> : null) },
          { key: 'a', header: '', align: 'right', render: (c) => !c.is_system && <Button size="icon" variant="ghost" onClick={() => openForm(c)}><Pencil className="h-4 w-4" /></Button> },
        ]} />
      <Modal open={open} onClose={() => setOpen(false)} title={edit ? 'Editar categoria' : 'Nova categoria'} size="sm"
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
        <div className="space-y-3">
          <Input label="Nome *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Select label="Tipo" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} disabled={!!edit} options={[{ value: 'despesa', label: 'Despesa' }, { value: 'receita', label: 'Receita' }]} />
          <Checkbox label="Entra no cálculo do lucro" hint="Desmarque para movimentações que não são resultado (ex.: aporte de capital, retirada do proprietário)." checked={f.in_result} onChange={(v) => setF({ ...f, in_result: v })} />
          {edit && <Checkbox label="Ativa" checked={f.active} onChange={(v) => setF({ ...f, active: v })} />}
        </div>
      </Modal>
    </Card>
  );
}
