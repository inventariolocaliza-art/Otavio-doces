import { useEffect, useState } from 'react';
import { useUrlAction } from '@/hooks/useUrlAction';
import { useNavigate } from 'react-router-dom';
import { Plus, Store, MapPin, CalendarDays, Trophy, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase, must } from '@/lib/supabase';
import type { Fair, FairResult } from '@/lib/types';
import { brl, fmtDate, num, parseNum, pct, toInput } from '@/lib/format';
import { useFetch } from '@/hooks/useFetch';
import { useUI } from '@/contexts/UIContext';
import { Card, StatCard, StatusBadge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, NumberInput, Textarea } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { EmptyState, PageHeader, SearchInput, Spinner, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';
import { COLOR_EXPENSE, COLOR_PROFIT, COLOR_REVENUE, ChartTooltip, compactBRL } from '@/components/charts';

type Tab = 'feiras' | 'comparativo';

export default function FeirasPage() {
  const nav = useNavigate();
  const [tab, setTab] = useState<Tab>('feiras');
  const [open, setOpen] = useState(false);
  useUrlAction({ acao: () => setOpen(true), aba: (v) => (v === 'comparativo' || v === 'feiras') && setTab(v) });
  const [search, setSearch] = useState('');
  const results = useFetch(async () => must(await supabase.from('v_fair_results').select('*').order('fair_date', { ascending: false })) as FairResult[], []);

  const list = (results.data ?? []).filter((f) => !search || f.name.toLowerCase().includes(search.toLowerCase()) || (f.location ?? '').toLowerCase().includes(search.toLowerCase()));
  const closed = (results.data ?? []).filter((f) => f.status === 'encerrada');
  const best = [...closed].sort((a, b) => b.profit - a.profit)[0];
  const totalProfit = closed.reduce((s, f) => s + Number(f.profit), 0);

  return (
    <div>
      <PageHeader title="Feiras" subtitle="Controle completo de cada evento: saída, vendas, retorno, despesas e resultado"
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Nova feira</Button>} />
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Feiras encerradas" value={closed.length} icon={Store} tone="forest" />
        <StatCard label="Lucro acumulado (encerradas)" value={brl(totalProfit)} icon={TrendingUp} highlight />
        <StatCard label="Melhor feira" value={best ? best.name : '—'} hint={best ? `${brl(best.profit)} de lucro · margem ${pct(best.margin)}` : undefined} icon={Trophy} tone="gold" />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'feiras', label: 'Feiras' }, { value: 'comparativo', label: 'Comparativo de rentabilidade' }]} />

      {tab === 'feiras' && (
        results.loading ? <Spinner /> : (results.data ?? []).length === 0 ? (
          <EmptyState icon={<Store className="h-10 w-10" />} title="Nenhuma feira cadastrada" description="Cadastre a próxima feira, registre os produtos levados e acompanhe as vendas em tempo real."
            action={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Cadastrar feira</Button>} />
        ) : (
          <>
            <SearchInput value={search} onChange={setSearch} placeholder="Pesquisar feira ou local..." className="mb-4 sm:max-w-sm" />
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {list.map((f) => (
                <button key={f.fair_id} onClick={() => nav(`/feiras/${f.fair_id}`)}
                  className="glass p-5 text-left transition hover:-translate-y-0.5 hover:border-gold hover:shadow-[0_12px_40px_rgba(41,59,49,0.16)]">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-serif text-lg font-semibold text-forest">{f.name}</h3>
                    <StatusBadge status={f.status} />
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500"><CalendarDays className="h-3.5 w-3.5" />{fmtDate(f.fair_date)}
                    {f.location && <><MapPin className="ml-2 h-3.5 w-3.5" />{f.location}</>}</p>
                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-white/60 p-2"><p className="text-[10px] uppercase text-gray-500">Faturamento</p><p className="text-sm font-semibold">{brl(f.revenue)}</p></div>
                    <div className="rounded-xl bg-white/60 p-2"><p className="text-[10px] uppercase text-gray-500">Lucro</p><p className={`text-sm font-semibold ${f.profit < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{brl(f.profit)}</p></div>
                    <div className="rounded-xl bg-white/60 p-2"><p className="text-[10px] uppercase text-gray-500">Vendidos</p><p className="text-sm font-semibold">{num(f.total_sold)}/{num(f.total_sent)}</p></div>
                  </div>
                </button>
              ))}
            </div>
          </>
        )
      )}

      {tab === 'comparativo' && (
        closed.length === 0 ? <EmptyState title="Sem feiras encerradas" description="O comparativo considera apenas feiras com fechamento definitivo." /> : (
          <div className="space-y-5">
            <Card title="Faturamento, despesas e lucro por feira">
              <div className="h-80">
                <ResponsiveContainer>
                  <BarChart data={[...closed].reverse().slice(-12)} margin={{ left: 10 }}>
                    <CartesianGrid strokeDasharray="4 6" vertical={false} stroke="rgba(41,59,49,0.08)" />
                    <XAxis tickLine={false} axisLine={false} dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-15} textAnchor="end" height={50} />
                    <YAxis tickLine={false} axisLine={false} tickFormatter={compactBRL} />
                    <Tooltip content={<ChartTooltip />} />
                    <Legend />
                    <Bar dataKey="revenue" name="Faturamento" fill={COLOR_REVENUE} radius={[8, 8, 8, 8]} maxBarSize={26} />
                    <Bar dataKey="expenses" name="Despesas" fill={COLOR_EXPENSE} radius={[8, 8, 8, 8]} maxBarSize={26} />
                    <Bar dataKey="profit" name="Lucro" fill={COLOR_PROFIT} radius={[8, 8, 8, 8]} maxBarSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card title="Ranking de rentabilidade" padded={false}>
              <DataTable rows={[...closed].sort((a, b) => b.profit - a.profit)} rowKey={(f) => f.fair_id} onRowClick={(f) => nav(`/feiras/${f.fair_id}`)}
                columns={[
                  { key: 'r', header: '#', render: (f) => <span className="font-semibold text-gold-600">{[...closed].sort((a, b) => b.profit - a.profit).indexOf(f) + 1}º</span> },
                  { key: 'n', header: 'Feira', render: (f) => <div><p className="font-medium">{f.name}</p><p className="text-xs text-gray-500">{fmtDate(f.fair_date)}</p></div> },
                  { key: 'v', header: 'Vendido', align: 'right', hideOnMobile: true, render: (f) => `${num(f.total_sold)} de ${num(f.total_sent)}` },
                  { key: 'f', header: 'Faturamento', align: 'right', render: (f) => brl(f.revenue) },
                  { key: 'c', header: 'CMV', align: 'right', hideOnMobile: true, render: (f) => brl(f.cmv) },
                  { key: 'd', header: 'Despesas', align: 'right', hideOnMobile: true, render: (f) => brl(f.expenses) },
                  { key: 'p', header: 'Perdas', align: 'right', hideOnMobile: true, render: (f) => brl(f.loss_cost) },
                  { key: 'l', header: 'Lucro', align: 'right', render: (f) => <span className={`font-semibold ${f.profit < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{brl(f.profit)}</span> },
                  { key: 'm', header: 'Margem', align: 'right', render: (f) => pct(f.margin) },
                ]} />
            </Card>
          </div>
        )
      )}

      <FairForm open={open} onClose={() => setOpen(false)} fair={null} onSaved={(f) => nav(`/feiras/${f.id}`)} />
    </div>
  );
}

export function FairForm({ open, onClose, fair, onSaved }: { open: boolean; onClose: () => void; fair: Fair | null; onSaved: (f: Fair) => void }) {
  const { toast } = useUI();
  const [f, setF] = useState({ name: '', location: '', fair_date: '', start_time: '', end_time: '', responsible: '', expected_expenses: '', notes: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    setF(fair ? {
      name: fair.name, location: fair.location ?? '', fair_date: fair.fair_date, start_time: fair.start_time?.slice(0, 5) ?? '', end_time: fair.end_time?.slice(0, 5) ?? '',
      responsible: fair.responsible ?? '', expected_expenses: toInput(fair.expected_expenses, 2), notes: fair.notes ?? '',
    } : { name: '', location: '', fair_date: '', start_time: '', end_time: '', responsible: '', expected_expenses: '', notes: '' });
  }, [open, fair]);

  async function save() {
    if (f.name.trim().length < 2) return setErr('Informe o nome da feira.');
    if (!f.fair_date) return setErr('Informe a data.');
    const exp = f.expected_expenses === '' ? 0 : parseNum(f.expected_expenses);
    if (Number.isNaN(exp) || exp < 0) return setErr('Despesas previstas inválidas.');
    if (f.start_time && f.end_time && f.end_time <= f.start_time) return setErr('O horário de término deve ser após o início.');
    setBusy(true);
    const payload = {
      name: f.name.trim(), location: f.location.trim() || null, fair_date: f.fair_date, start_time: f.start_time || null, end_time: f.end_time || null,
      responsible: f.responsible.trim() || null, expected_expenses: exp, notes: f.notes.trim() || null,
    };
    const res = fair ? await supabase.from('fairs').update(payload).eq('id', fair.id).select().single() : await supabase.from('fairs').insert(payload).select().single();
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success('Feira salva.');
    onSaved(res.data as Fair);
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={fair ? 'Editar feira' : 'Nova feira'} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nome da feira *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus wrapClassName="sm:col-span-2" />
        <Input label="Localização" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} wrapClassName="sm:col-span-2" />
        <Input label="Data *" type="date" value={f.fair_date} onChange={(e) => setF({ ...f, fair_date: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Início" type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} />
          <Input label="Término" type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} />
        </div>
        <Input label="Responsável" value={f.responsible} onChange={(e) => setF({ ...f, responsible: e.target.value })} />
        <NumberInput label="Despesas previstas (R$)" value={f.expected_expenses} onChange={(e) => setF({ ...f, expected_expenses: e.target.value })} hint="Estimativa para planejamento (não lança no financeiro)." />
        <Textarea label="Observações" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} wrapClassName="sm:col-span-2" />
      </div>
      {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    </Modal>
  );
}
