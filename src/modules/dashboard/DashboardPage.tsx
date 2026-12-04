import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight, ArrowDownRight, ArrowRight, Wallet, PiggyBank, Package, ShoppingCart, Trash2, AlertTriangle, CalendarClock,
  Factory, Store, HandCoins, TrendingDown, type LucideIcon,
} from 'lucide-react';
import { Area, AreaChart, Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { supabase } from '@/lib/supabase';
import { ProductThumb } from '@/components/ui/ProductThumb';
import { rpc } from '@/lib/supabase';
import { addDays, brl, daysUntil, fmtDate, fmtMonth, num, pct, todaySP } from '@/lib/format';
import { PERIOD_LABELS, lastDayOfMonth, lastMonths, periodRange, type Period, type PeriodKey } from '@/lib/periods';
import { SALE_ORIGINS, label } from '@/lib/constants';
import { useFetch } from '@/hooks/useFetch';
import { useAuth } from '@/contexts/AuthContext';
import { useProducts } from '@/hooks/useLookups';
import { NewSaleModal } from '@/modules/vendas/SaleDialogs';
import { Plus } from 'lucide-react';
import { Spinner } from '@/components/ui/Misc';
import { AXIS_TICK, AreaGradient, COLOR_EXPENSE, COLOR_PROFIT, COLOR_REVENUE, ChartTooltip, GRID_STROKE, LegendChips, compactBRL } from '@/components/charts';
import type { MonthRow } from '@/modules/financeiro/FinanceiroPage';

interface Dash {
  revenue: number; sales_count: number; cmv: number; opex: number; expenses_total: number; other_income: number; waste_loss: number; waste_count: number;
  net_profit: number; received: number; paid: number; balance: number; stock_value: number; purchases_count: number; purchases_total: number;
  payables_overdue: number; payables_overdue_count: number; payables_soon: number; payables_soon_count: number;
  receivables_pending: number; receivables_pending_count: number; receivables_overdue: number;
  top_products: { product_id: string; product_name: string; unit: string; quantity: number; revenue: number; profit: number }[];
  low_stock: { id: string; name: string; unit: string; current_qty: number; min_qty: number }[];
  low_stock_count: number;
  expiring: { id: string; name: string; unit: string; current_qty: number; expiry_date: string }[];
  production_today: { name: string; unit: string; planned: number; produced: number; status: string }[];
  last_fairs: { fair_id: string; name: string; fair_date: string; revenue: number; expenses: number; profit: number; margin: number | null }[];
  daily: { day: string; sales_count: number; revenue: number; expenses: number }[];
}
interface ByOrigin { origin: string; sales_count: number; revenue: number }

/**
 * Período anterior equivalente. Se o período atual ainda está em andamento (ex.: dia 1 a 21 do mês),
 * compara com o MESMO trecho do período anterior (dia 1 a 21 do mês passado) — comparação justa.
 */
function previousPeriod(p: Period): { start: string; end: string } {
  const today = todaySP();
  const end = p.end > today && p.start <= today ? today : p.end; // fim efetivo (até hoje)
  const elapsed = Math.round((new Date(end + 'T12:00:00Z').getTime() - new Date(p.start + 'T12:00:00Z').getTime()) / 86400000);
  if (p.key === 'mes' || p.key === 'mes_anterior') {
    const start = addDays(p.start, -1).slice(0, 8) + '01';
    const last = lastDayOfMonth(start);
    const e = addDays(start, elapsed);
    return { start, end: e > last ? last : e };
  }
  if (p.key === 'ano') {
    const y = Number(p.start.slice(0, 4)) - 1;
    const e = `${y}${end.slice(4)}`;
    return { start: `${y}-01-01`, end: e.endsWith('02-29') ? `${y}-02-28` : e };
  }
  const prevEnd = addDays(p.start, -1);
  return { start: addDays(prevEnd, -elapsed), end: addDays(addDays(prevEnd, -elapsed), elapsed) };
}

function change(cur: number | undefined, prev: number | undefined): number | null {
  if (cur === undefined || prev === undefined || !prev) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

// ---------------------------------------------------------------- peças visuais
function Glass({ children, className = '', dark = false }: { children: ReactNode; className?: string; dark?: boolean }) {
  return (
    <div className={`relative p-5 ${dark ? 'glass-dark' : 'glass'} ${className}`}>
      <div className="relative">{children}</div>
    </div>
  );
}

function IconChip({ icon: Icon, dark }: { icon: LucideIcon; dark?: boolean }) {
  return (
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${dark ? 'border-white/15 bg-white/10 text-gold' : 'border-white/80 bg-white/70 text-forest'}`}>
      <Icon className="h-4 w-4" />
    </span>
  );
}

/** Variação vs. período anterior. `inverse`: subir é ruim (ex.: despesas). */
function Delta({ value, inverse = false, dark = false, suffix = 'vs período anterior' }: { value: number | null; inverse?: boolean; dark?: boolean; suffix?: string }) {
  if (value === null || !Number.isFinite(value)) {
    return <p className={`text-xs ${dark ? 'text-white/60' : 'text-gray-500'}`}>sem base de comparação</p>;
  }
  const up = value >= 0;
  const good = inverse ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const tone = dark
    ? 'bg-white/15 text-gold-200'
    : good ? 'bg-forest-50 text-forest ring-1 ring-forest-100' : 'bg-red-50 text-red-700 ring-1 ring-red-100';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-semibold tabular-nums ${tone}`}>
        <Icon className="h-3.5 w-3.5" />{up ? '+' : '−'}{pct(Math.abs(value))}
      </span>
      <span className={`text-xs ${dark ? 'text-white/70' : 'text-gray-500'}`}>{suffix}</span>
    </div>
  );
}

function Metric({ title, value, icon, dark, children, className = '' }: {
  title: string; value: ReactNode; icon: LucideIcon; dark?: boolean; children?: ReactNode; className?: string;
}) {
  return (
    <Glass dark={dark} className={className}>
      <div className="flex items-start justify-between gap-3">
        <p className={`text-sm font-semibold ${dark ? 'text-white' : 'text-forest'}`}>{title}</p>
        <IconChip icon={icon} dark={dark} />
      </div>
      <p className={`mt-3 whitespace-nowrap text-[26px] font-bold leading-none tracking-tight tabular-nums sm:text-3xl ${dark ? 'text-gold' : 'text-forest'}`}>{value}</p>
      <div className="mt-3">{children}</div>
    </Glass>
  );
}

const PERIODS: PeriodKey[] = ['hoje', 'semana', 'mes', 'mes_anterior', 'ano', 'personalizado'];

function PeriodPills({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full border border-white/70 bg-white/55 p-1 shadow-[0_4px_20px_rgba(41,59,49,0.08)] backdrop-blur-xl">
        {PERIODS.map((k) => (
          <button key={k} onClick={() => onChange(periodRange(k, { start: value.start, end: value.end }))}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${value.key === k ? 'bg-forest text-gold shadow' : 'text-forest/70 hover:text-forest'}`}>
            {PERIOD_LABELS[k]}
          </button>
        ))}
      </div>
      {value.key === 'personalizado' && (
        <div className="flex items-center gap-2 self-end text-xs text-gray-600">
          <input type="date" value={value.start} onChange={(e) => e.target.value && onChange({ ...value, start: e.target.value })}
            className="h-9 rounded-full border border-white/70 bg-white/60 px-3 backdrop-blur" aria-label="Data inicial" />
          até
          <input type="date" value={value.end} min={value.start} onChange={(e) => e.target.value && onChange({ ...value, end: e.target.value })}
            className="h-9 rounded-full border border-white/70 bg-white/60 px-3 backdrop-blur" aria-label="Data final" />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- página
export default function DashboardPage() {
  const { hasModule, profile } = useAuth();
  const fin = hasModule('financeiro');
  const canSell = hasModule('vendas');
  const [saleOpen, setSaleOpen] = useState(false);
  const products = useProducts();
  const [period, setPeriod] = useState(periodRange('mes'));
  const prev = previousPeriod(period);
  const dash = useFetch(() => rpc<Dash>('dashboard', { p_start: period.start, p_end: period.end }), [period.start, period.end]);
  const before = useFetch(() => rpc<Dash>('dashboard', { p_start: prev.start, p_end: prev.end }), [prev.start, prev.end]);
  const origins = useFetch(() => rpc<ByOrigin[]>('rpt_sales_by_origin', { p_start: period.start, p_end: period.end }), [period.start, period.end]);
  const months = lastMonths(12);
  const monthly = useFetch(() => rpc<MonthRow[]>('rpt_monthly', { p_start: months.start, p_end: months.end }), []);

  const d = dash.data;
  const p = before.data ?? undefined;
  const daily = (d?.daily ?? []).map((x) => ({ ...x, label: fmtDate(x.day).slice(0, 5) }));
  const hasDaily = daily.some((x) => x.revenue || x.expenses);
  const evoAll = (monthly.data ?? []).map((m) => ({ label: fmtMonth(m.month), revenue: m.revenue, expenses: Number(m.cmv) + Number(m.opex) + Number(m.waste), profit: m.net_profit }));
  // omite meses vazios antes do primeiro registro (mantém no mínimo 6 meses)
  const firstData = evoAll.findIndex((m) => m.revenue || m.expenses || m.profit);
  const evo = firstData < 0 ? evoAll : evoAll.slice(Math.min(firstData, Math.max(0, evoAll.length - 6)));
  const hasEvo = evo.some((x) => x.revenue || x.expenses);
  const first = (profile?.full_name || '').split(' ')[0];

  // divisão do faturamento por origem (3 principais + outros)
  const og = [...(origins.data ?? [])].sort((a, b) => b.revenue - a.revenue);
  const split = og.slice(0, 3).map((o) => ({ label: label(SALE_ORIGINS, o.origin), value: o.revenue }));
  if (og.length > 3) split[2] = { label: 'Outros', value: og.slice(2).reduce((s, o) => s + o.revenue, 0) };

  return (
    <div>

      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl font-semibold tracking-tight text-forest sm:text-4xl">{first ? `Olá, ${first}` : 'Visão Geral'}</h1>
          <p className="mt-1 text-sm text-forest/70">Faturamento, resultado e o que precisa da sua atenção.</p>
        </div>
        <div className="flex flex-col items-stretch gap-3 sm:items-end lg:flex-row lg:items-center">
          {canSell && (
            <button onClick={() => setSaleOpen(true)}
              className="group hidden items-center justify-center gap-2 self-end rounded-full bg-forest py-2.5 pl-2.5 pr-5 text-sm font-semibold text-gold shadow-[0_8px_24px_rgba(41,59,49,0.28)] transition hover:-translate-y-0.5 hover:bg-forest-600 sm:inline-flex">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold text-forest transition group-hover:rotate-90">
                <Plus className="h-4 w-4" strokeWidth={2.5} />
              </span>
              Nova venda
            </button>
          )}
          <PeriodPills value={period} onChange={setPeriod} />
        </div>
      </div>

      {/* Ação rápida no celular: botão flutuante */}
      {canSell && (
        <button onClick={() => setSaleOpen(true)} aria-label="Nova venda"
          className="fixed bottom-6 right-5 z-30 flex h-14 items-center gap-2 rounded-full bg-forest pl-4 pr-5 text-sm font-semibold text-gold shadow-[0_10px_30px_rgba(41,59,49,0.4)] active:scale-95 sm:hidden">
          <Plus className="h-5 w-5" strokeWidth={2.5} /> Nova venda
        </button>
      )}
      {canSell && (
        <NewSaleModal open={saleOpen} onClose={() => setSaleOpen(false)} products={products.data ?? []}
          onSaved={() => { dash.reload(); origins.reload(); monthly.reload(); products.reload(); }} />
      )}

      {dash.loading && !d ? <Spinner /> : dash.error ? <p className="text-sm text-red-600">{dash.error}</p> : d && (
        <>
          {/* ---------- bloco principal ---------- */}
          <div className="mb-5 grid gap-5 xl:grid-cols-[1.05fr_1fr]">
            <Glass className="flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <p className="text-base font-semibold text-forest">Faturamento</p>
                <span className="rounded-lg border border-white/80 bg-white/80 px-2 py-0.5 text-[11px] font-bold text-forest">R$</span>
              </div>
              <p className="mt-3 whitespace-nowrap text-4xl font-bold leading-none tracking-tight text-forest tabular-nums sm:text-5xl">{brl(d.revenue)}</p>
              <div className="mt-3"><Delta value={change(d.revenue, p?.revenue)} /></div>
              <p className="mt-2 text-xs text-gray-500">{num(d.sales_count, 0)} venda(s) · ticket médio {brl(d.sales_count ? d.revenue / d.sales_count : 0)}</p>

              <div className="mt-5 flex flex-wrap gap-2">
                <Link to="/vendas" className="inline-flex items-center gap-2 rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-gold shadow-sm transition hover:bg-forest-600">
                  Ver vendas <ArrowUpRight className="h-4 w-4" />
                </Link>
                <Link to="/relatorios" className="inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/70 px-5 py-2.5 text-sm font-semibold text-forest transition hover:bg-white">
                  Ver relatórios <ArrowRight className="h-4 w-4" />
                </Link>
              </div>

              <div className="mt-auto pt-5">
                <div className="grid grid-cols-3 divide-x divide-forest/10 rounded-2xl border border-white/70 bg-white/45 p-3">
                  {(split.length ? split : [{ label: 'Doceria', value: 0 }, { label: 'Encomendas', value: 0 }, { label: 'Feiras', value: 0 }]).map((s) => (
                    <div key={s.label} className="min-w-0 px-3 first:pl-1">
                      <p className="truncate text-[11px] text-gray-500">{s.label}</p>
                      <p className="mt-0.5 truncate text-sm font-bold text-forest tabular-nums">{brl(s.value)}</p>
                    </div>
                  ))}
                </div>
              </div>
            </Glass>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {fin ? (
                <>
                  <Metric title="Lucro líquido estimado" value={brl(d.net_profit)} icon={PiggyBank} dark>
                    <Delta value={change(d.net_profit, p?.net_profit)} dark />
                    <p className="mt-2 text-xs text-white/60">Margem {d.revenue ? pct((d.net_profit / d.revenue) * 100) : '—'}</p>
                  </Metric>
                  <Metric title="Saldo disponível" value={brl(d.balance)} icon={Wallet}>
                    <p className="text-xs text-gray-500">Tudo que entrou − tudo que saiu</p>
                    <p className="mt-1 text-xs text-gray-500">A receber: <strong className="text-forest">{brl(d.receivables_pending)}</strong></p>
                  </Metric>
                  <Metric title="Total de despesas" value={brl(d.expenses_total)} icon={TrendingDown}>
                    <Delta value={change(d.expenses_total, p?.expenses_total)} inverse />
                    <p className="mt-2 text-xs text-gray-500">Operacionais: {brl(d.opex)}</p>
                  </Metric>
                  <Metric title="Contas vencidas" value={brl(d.payables_overdue)} icon={AlertTriangle}>
                    <p className="text-xs text-gray-500">{d.payables_overdue_count} vencida(s) · {d.payables_soon_count} vence(m) em 7 dias</p>
                    {d.payables_overdue_count > 0 && <Link to="/financeiro" className="mt-1 inline-block text-xs font-semibold text-forest hover:underline">Resolver agora →</Link>}
                  </Metric>
                </>
              ) : (
                <>
                  <Metric title="Custo do vendido" value={brl(d.cmv)} icon={PiggyBank} dark><Delta value={change(d.cmv, p?.cmv)} dark /></Metric>
                  <Metric title="Valor em estoque" value={brl(d.stock_value)} icon={Package}><p className="text-xs text-gray-500">Saldo × custo médio</p></Metric>
                  <Metric title="Compras" value={brl(d.purchases_total)} icon={ShoppingCart}><Delta value={change(d.purchases_total, p?.purchases_total)} inverse /></Metric>
                  <Metric title="Desperdícios" value={brl(d.waste_loss)} icon={Trash2}><Delta value={change(d.waste_loss, p?.waste_loss)} inverse /></Metric>
                </>
              )}
            </div>
          </div>

          {/* ---------- linha secundária ---------- */}
          {fin && (
            <div className="mb-5 grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
              <Metric title="Valor em estoque" value={brl(d.stock_value)} icon={Package}><p className="text-xs text-gray-500">Saldo × custo médio · {d.low_stock_count} item(ns) abaixo do mínimo</p></Metric>
              <Metric title="Compras no período" value={brl(d.purchases_total)} icon={ShoppingCart}>
                <Delta value={change(d.purchases_total, p?.purchases_total)} inverse suffix={`${d.purchases_count} compra(s)`} />
              </Metric>
              <Metric title="Desperdícios" value={brl(d.waste_loss)} icon={Trash2}>
                <Delta value={change(d.waste_loss, p?.waste_loss)} inverse suffix={`${d.waste_count} registro(s)`} />
              </Metric>
              <Metric title="A receber" value={brl(d.receivables_pending)} icon={HandCoins}>
                <p className="text-xs text-gray-500">{d.receivables_pending_count} lançamento(s){d.receivables_overdue ? ` · ${brl(d.receivables_overdue)} em atraso` : ''}</p>
              </Metric>
            </div>
          )}

          {/* ---------- gráficos ---------- */}
          <div className="mb-5 grid gap-5 xl:grid-cols-3">
            <Glass className="xl:col-span-2">
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="text-base font-semibold text-forest">{fin ? 'Faturamento e despesas' : 'Faturamento'}</p>
                  <p className="text-xs text-gray-500">Dia a dia · {fmtDate(period.start)} a {fmtDate(period.end)}</p>
                </div>
                <LegendChips items={[
                  { label: 'Faturamento', color: COLOR_REVENUE, value: brl(daily.reduce((s, x) => s + Number(x.revenue), 0)) },
                  ...(fin ? [{ label: 'Despesas', color: COLOR_EXPENSE, value: brl(daily.reduce((s, x) => s + Number(x.expenses), 0)) }] : []),
                ]} />
              </div>
              {!hasDaily ? <EmptyChart /> : (
                <div className="h-72" role="img" aria-label="Gráfico de área do faturamento e despesas por dia">
                  <ResponsiveContainer>
                    <AreaChart data={daily} margin={{ top: 6, right: 6, left: -6, bottom: 0 }}>
                      <defs>
                        <AreaGradient id="dash-rev" color={COLOR_REVENUE} from={0.32} />
                        <AreaGradient id="dash-exp" color={COLOR_EXPENSE} from={0.28} />
                      </defs>
                      <CartesianGrid vertical={false} stroke={GRID_STROKE} strokeDasharray="4 6" />
                      <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={24} dy={6} />
                      <YAxis tickFormatter={compactBRL} tick={AXIS_TICK} tickLine={false} axisLine={false} width={68} />
                      <Tooltip content={<ChartTooltip />} cursor={{ stroke: COLOR_REVENUE, strokeOpacity: 0.25, strokeDasharray: '4 4' }} />
                      {fin && (
                        <Area dataKey="expenses" name="Despesas" type="monotone" stroke={COLOR_EXPENSE} strokeWidth={2.5} fill="url(#dash-exp)"
                          dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: COLOR_EXPENSE }} />
                      )}
                      <Area dataKey="revenue" name="Faturamento" type="monotone" stroke={COLOR_REVENUE} strokeWidth={2.5} fill="url(#dash-rev)"
                        dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff', fill: COLOR_REVENUE }} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Glass>
            <Glass>
              <div className="mb-5 flex items-start justify-between">
                <div>
                  <p className="text-base font-semibold text-forest">Produtos mais vendidos</p>
                  <p className="text-xs text-gray-500">Por faturamento no período</p>
                </div>
                <Link to="/vendas?aba=analise" className="rounded-full border border-white/80 bg-white/70 px-3 py-1 text-xs font-semibold text-forest hover:bg-white">ver todos</Link>
              </div>
              {d.top_products.length === 0 ? <EmptyChart /> : <TopProducts items={d.top_products} />}
            </Glass>
          </div>

          {fin && (
            <Glass className="mb-5">
              <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <p className="text-base font-semibold text-forest">Evolução financeira</p>
                  <p className="text-xs text-gray-500">Mês a mês · custos = custo do vendido + despesas operacionais + perdas</p>
                </div>
                <LegendChips items={[
                  { label: 'Faturamento', color: COLOR_REVENUE, value: brl(evo.reduce((s, x) => s + Number(x.revenue), 0)) },
                  { label: 'Custos e despesas', color: COLOR_EXPENSE, value: brl(evo.reduce((s, x) => s + Number(x.expenses), 0)) },
                  { label: 'Lucro líquido', color: COLOR_PROFIT, value: brl(evo.reduce((s, x) => s + Number(x.profit), 0)), dashed: true },
                ]} />
              </div>
              {!hasEvo ? <EmptyChart /> : (
                <div className="h-80" role="img" aria-label="Gráfico da evolução de faturamento, custos e lucro nos últimos 12 meses">
                  <ResponsiveContainer>
                    <ComposedChart data={evo} margin={{ top: 6, right: 6, left: -6, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={GRID_STROKE} strokeDasharray="4 6" />
                      <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} dy={6} />
                      <YAxis tickFormatter={compactBRL} tick={AXIS_TICK} tickLine={false} axisLine={false} width={68} />
                      <ReferenceLine y={0} stroke="rgba(41,59,49,0.25)" />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(41,59,49,0.05)', radius: 12 } as object} />
                      <Bar dataKey="revenue" name="Faturamento" fill={COLOR_REVENUE} radius={[8, 8, 8, 8]} maxBarSize={22} />
                      <Bar dataKey="expenses" name="Custos e despesas" fill={COLOR_EXPENSE} radius={[8, 8, 8, 8]} maxBarSize={22} />
                      <Line dataKey="profit" name="Lucro líquido" type="monotone" stroke={COLOR_PROFIT} strokeWidth={2.5} strokeDasharray="7 5"
                        dot={{ r: 3.5, strokeWidth: 2, stroke: '#fff', fill: COLOR_PROFIT }} activeDot={{ r: 5.5, strokeWidth: 2, stroke: '#fff', fill: COLOR_PROFIT }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Glass>
          )}

          {/* ---------- atenção ---------- */}
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            <ListCard title="Estoque baixo" icon={AlertTriangle} link="/estoque" count={d.low_stock_count} empty="Nenhum item abaixo do mínimo.">
              {d.low_stock.map((x) => (
                <li key={x.id} className="flex justify-between gap-2 py-2"><span className="truncate">{x.name}</span>
                  <span className="whitespace-nowrap tabular-nums font-semibold text-red-600">{num(x.current_qty)}<span className="font-normal text-gray-400">/{num(x.min_qty)} {x.unit}</span></span></li>
              ))}
            </ListCard>
            <ListCard title="Validade próxima" icon={CalendarClock} link="/estoque" count={d.expiring.length} empty="Nada vencendo nos próximos 7 dias.">
              {d.expiring.map((x) => { const dd = daysUntil(x.expiry_date); return (
                <li key={x.id} className="flex justify-between gap-2 py-2"><span className="truncate">{x.name}</span>
                  <span className={`rounded-lg px-2 py-0.5 text-xs font-semibold ${dd < 0 ? 'bg-red-50 text-red-700' : 'bg-gold-100 text-gold-700'}`}>{dd < 0 ? 'vencido' : dd === 0 ? 'hoje' : `${dd} dia(s)`}</span></li>
              ); })}
            </ListCard>
            <ListCard title="Produção de hoje" icon={Factory} link="/producao" count={d.production_today.length} empty="Nenhuma produção planejada para hoje.">
              {d.production_today.map((x) => (
                <li key={x.name} className="flex justify-between gap-2 py-2"><span className="truncate">{x.name}</span>
                  <span className="whitespace-nowrap tabular-nums"><strong className="text-forest">{num(x.produced)}</strong>/{num(x.planned)} {x.unit}</span></li>
              ))}
            </ListCard>
            <ListCard title="Últimas feiras" icon={Store} link="/feiras" count={d.last_fairs.length} empty="Nenhuma feira encerrada.">
              {d.last_fairs.map((f) => (
                <li key={f.fair_id} className="py-2">
                  <Link to={`/feiras/${f.fair_id}`} className="flex justify-between gap-2 hover:text-forest">
                    <span className="min-w-0"><span className="block truncate">{f.name}</span><span className="text-xs text-gray-500">{fmtDate(f.fair_date)} · {brl(f.revenue)}</span></span>
                    <span className={`whitespace-nowrap text-right tabular-nums font-semibold ${f.profit < 0 ? 'text-red-600' : 'text-forest'}`}>{brl(f.profit)}<span className="block text-[10px] font-normal text-gray-500">{pct(f.margin)}</span></span>
                  </Link>
                </li>
              ))}
            </ListCard>
          </div>
        </>
      )}
    </div>
  );
}

/** Ranking moderno: posição, foto, nome, barra proporcional e valor. */
function TopProducts({ items }: { items: Dash['top_products'] }) {
  const ids = items.map((i) => i.product_id).join(',');
  const photos = useFetch(async () => {
    if (!ids) return {} as Record<string, string | null>;
    const { data } = await supabase.from('products').select('id, image_path').in('id', ids.split(','));
    return Object.fromEntries((data ?? []).map((p: { id: string; image_path: string | null }) => [p.id, p.image_path]));
  }, [ids]);
  const max = Math.max(...items.map((i) => Number(i.revenue)), 1);
  return (
    <ol className="space-y-3.5">
      {items.map((it, idx) => (
        <li key={it.product_id} className="flex items-center gap-3">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${idx === 0 ? 'bg-forest text-gold' : 'border border-white/80 bg-white/70 text-forest/70'}`}>
            {idx + 1}
          </span>
          <ProductThumb path={photos.data?.[it.product_id]} name={it.product_name} size={38} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <p className="truncate text-sm font-semibold text-forest" title={it.product_name}>{it.product_name}</p>
              <p className="shrink-0 text-sm font-bold tabular-nums text-forest">{brl(it.revenue)}</p>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-forest/10">
                <div className="h-full rounded-full bg-gradient-to-r from-forest to-gold-500 transition-[width] duration-700" style={{ width: `${Math.max(4, (Number(it.revenue) / max) * 100)}%` }} />
              </div>
              <span className="shrink-0 text-[11px] tabular-nums text-gray-500">{num(it.quantity)} {it.unit}</span>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function EmptyChart() {
  return <div className="flex h-72 items-center justify-center rounded-2xl bg-white/40 text-sm text-gray-500">Sem dados no período selecionado.</div>;
}

function ListCard({ title, icon, link, count, empty, children }: {
  title: string; icon: LucideIcon; link: string; count: number; empty: string; children: ReactNode;
}) {
  return (
    <Glass>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-forest">{title}</p>
        <Link to={link} aria-label={`Abrir ${title}`}><IconChip icon={icon} /></Link>
      </div>
      {count === 0 ? <p className="py-4 text-center text-sm text-gray-500">{empty}</p> : <ul className="divide-y divide-forest/10 text-sm">{children}</ul>}
    </Glass>
  );
}
