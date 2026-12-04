import { useEffect, useMemo, useState } from 'react';
import { useUrlAction } from '@/hooks/useUrlAction';
import { Plus, TrendingUp, Receipt, Wallet, Clock } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Sale } from '@/lib/types';
import { PAYMENT_METHODS, SALE_ORIGINS, label } from '@/lib/constants';
import { brl, fmtDateTime, num, pct, tsRange } from '@/lib/format';
import { periodRange } from '@/lib/periods';
import { useFetch } from '@/hooks/useFetch';
import { useProducts } from '@/hooks/useLookups';
import { Card, StatCard, StatusBadge, Badge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { PageHeader, PeriodFilter, SearchInput, Tabs } from '@/components/ui/Misc';
import { Select } from '@/components/ui/Field';
import { CHART_COLORS, ChartTooltip, compactBRL } from '@/components/charts';
import { NewSaleModal, SaleDetailModal } from './SaleDialogs';
import { PedidosSiteTab, WEB_ORDERS_EVENT } from './PedidosSite';

type Tab = 'vendas' | 'analise' | 'pedidos';
interface ByProduct { product_id: string; product_name: string; unit: string; quantity: number; revenue: number; cmv: number; profit: number; margin: number | null }
interface ByOrigin { origin: string; sales_count: number; revenue: number }

export default function VendasPage() {
  const [tab, setTab] = useState<Tab>('vendas');
  const [period, setPeriod] = useState(periodRange('hoje'));
  const [origin, setOrigin] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  useUrlAction({ acao: () => setNewOpen(true), aba: (v) => (v === 'analise' || v === 'vendas' || v === 'pedidos') && setTab(v) });
  const [detail, setDetail] = useState<Sale | null>(null);
  const products = useProducts();

  const sales = useFetch(async () => {
    const { from, to } = tsRange(period.start, period.end);
    let q = supabase.from('sales').select('*, fairs(name)').gte('sale_date', from).lt('sale_date', to).order('sale_date', { ascending: false }).limit(3000);
    if (origin) q = q.eq('origin', origin);
    if (status) q = q.eq('status', status);
    return must(await q) as Sale[];
  }, [period.start, period.end, origin, status]);

  const newOrders = useFetch(async () => {
    const rows = must(await supabase.from('web_orders').select('id').eq('status', 'novo')) as { id: string }[];
    return rows.length;
  }, []);
  useEffect(() => {
    const on = () => newOrders.reload();
    window.addEventListener(WEB_ORDERS_EVENT, on);
    return () => window.removeEventListener(WEB_ORDERS_EVENT, on);
  }, [newOrders.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const byProduct = useFetch(() => rpc<ByProduct[]>('rpt_sales_by_product', { p_start: period.start, p_end: period.end }), [period.start, period.end, tab]);
  const byOrigin = useFetch(() => rpc<ByOrigin[]>('rpt_sales_by_origin', { p_start: period.start, p_end: period.end }), [period.start, period.end, tab]);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (sales.data ?? []).filter((v) => !s || String(v.sale_number).includes(s) || (v.customer_name ?? '').toLowerCase().includes(s));
  }, [sales.data, search]);

  const valid = (sales.data ?? []).filter((s) => s.status !== 'cancelada');
  const revenue = valid.reduce((a, s) => a + Number(s.total) - Number(s.returned_amount), 0);
  const receivable = valid.filter((s) => !s.is_paid).reduce((a, s) => a + Number(s.total) - Number(s.returned_amount), 0);
  const reload = () => { sales.reload(); byProduct.reload(); byOrigin.reload(); products.reload(); };

  return (
    <div>
      <PageHeader title="Vendas" subtitle="Doceria, encomendas, delivery e feiras"
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setNewOpen(true)}>Nova venda</Button>} />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <PeriodFilter value={period} onChange={setPeriod} />
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'vendas', label: 'Histórico' }, { value: 'pedidos', label: 'Pedidos do site', count: newOrders.data ?? 0 }, { value: 'analise', label: 'Produtos e origens' }]} />
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Faturamento" value={brl(revenue)} icon={TrendingUp} highlight />
        <StatCard label="Vendas" value={num(valid.length, 0)} icon={Receipt} tone="forest" />
        <StatCard label="Ticket médio" value={brl(valid.length ? revenue / valid.length : 0)} icon={Wallet} tone="gold" />
        <StatCard label="A receber" value={brl(receivable)} icon={Clock} tone={receivable > 0 ? 'amber' : 'green'} />
      </div>

      {tab === 'vendas' && (
        <Card padded={false}>
          <div className="flex flex-col gap-2 border-b border-gray-100 p-4 sm:flex-row">
            <SearchInput value={search} onChange={setSearch} placeholder="Nº da venda ou cliente..." className="sm:max-w-xs sm:flex-1" />
            <Select value={origin} onChange={(e) => setOrigin(e.target.value)} options={SALE_ORIGINS} placeholder="Todas as origens" wrapClassName="sm:w-48" />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Todos os status" wrapClassName="sm:w-48"
              options={[{ value: 'concluida', label: 'Concluída' }, { value: 'devolvida_parcial', label: 'Devolução parcial' }, { value: 'devolvida', label: 'Devolvida' }, { value: 'cancelada', label: 'Cancelada' }]} />
          </div>
          <DataTable
            rows={rows}
            loading={sales.loading}
            error={sales.error}
            rowKey={(s) => s.id}
            onRowClick={setDetail}
            empty="Nenhuma venda no período."
            rowClassName={(s) => (s.status === 'cancelada' ? 'opacity-50' : '')}
            columns={[
              { key: 'n', header: 'Nº', render: (s) => <span className="font-mono text-xs text-gray-500">#{s.sale_number}</span> },
              { key: 'd', header: 'Data/hora', render: (s) => <span className="whitespace-nowrap text-xs">{fmtDateTime(s.sale_date)}</span> },
              { key: 'o', header: 'Origem', render: (s) => <span className="text-xs">{label(SALE_ORIGINS, s.origin)}{s.fairs?.name ? ` · ${s.fairs.name}` : ''}</span> },
              { key: 'c', header: 'Cliente', hideOnMobile: true, render: (s) => s.customer_name ?? '—' },
              { key: 'p', header: 'Pagamento', hideOnMobile: true, render: (s) => <span className="text-xs">{label(PAYMENT_METHODS, s.payment_method)} {!s.is_paid && s.status !== 'cancelada' && <Badge tone="amber">a receber</Badge>}</span> },
              { key: 't', header: 'Total', align: 'right', render: (s) => <span className="tabular-nums font-semibold">{brl(s.total - s.returned_amount)}</span> },
              { key: 's', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
            ]}
          />
        </Card>
      )}

      {tab === 'pedidos' && <PedidosSiteTab onChanged={() => { reload(); newOrders.reload(); }} />}

      {tab === 'analise' && (
        <div className="grid gap-5 xl:grid-cols-3">
          <Card title="Produtos mais vendidos" subtitle="Quantidade e faturamento por produto" className="xl:col-span-2" padded={false}>
            <div className="h-72 p-4">
              <ResponsiveContainer>
                <BarChart data={(byProduct.data ?? []).slice(0, 10)} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid strokeDasharray="4 6" horizontal={false} stroke="rgba(41,59,49,0.08)" />
                  <XAxis tickLine={false} axisLine={false} type="number" tickFormatter={compactBRL} />
                  <YAxis tickLine={false} axisLine={false} type="category" dataKey="product_name" width={130} tick={{ fontSize: 11 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="revenue" name="Faturamento" fill={CHART_COLORS[0]} radius={[8, 8, 8, 8]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <DataTable
              rows={byProduct.data}
              loading={byProduct.loading}
              rowKey={(r) => r.product_id}
              empty="Sem vendas no período."
              columns={[
                { key: 'n', header: 'Produto', render: (r) => <span className="font-medium">{r.product_name}</span> },
                { key: 'q', header: 'Qtd.', align: 'right', render: (r) => `${num(r.quantity)} ${r.unit}` },
                { key: 'r', header: 'Faturamento', align: 'right', render: (r) => brl(r.revenue) },
                { key: 'c', header: 'Custo (CMV)', align: 'right', hideOnMobile: true, render: (r) => brl(r.cmv) },
                { key: 'p', header: 'Lucro bruto', align: 'right', render: (r) => <span className={r.profit < 0 ? 'text-red-600' : 'text-emerald-700'}>{brl(r.profit)}</span> },
                { key: 'm', header: 'Margem', align: 'right', hideOnMobile: true, render: (r) => pct(r.margin) },
              ]}
            />
          </Card>
          <Card title="Faturamento por origem">
            {(byOrigin.data ?? []).length === 0 ? (
              <p className="py-10 text-center text-sm text-gray-500">Sem vendas no período.</p>
            ) : (
              <>
                <div className="h-56">
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={byOrigin.data ?? []} dataKey="revenue" nameKey="origin" innerRadius={50} outerRadius={85} paddingAngle={2}>
                        {(byOrigin.data ?? []).map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                      </Pie>
                      <Tooltip content={<ChartTooltip labelMap={(v) => label(SALE_ORIGINS, String(v))} />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="mt-2 space-y-2 text-sm">
                  {(byOrigin.data ?? []).map((o, i) => (
                    <li key={o.origin} className="flex items-center justify-between">
                      <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />{label(SALE_ORIGINS, o.origin)}</span>
                      <span className="tabular-nums"><span className="text-xs text-gray-500">{o.sales_count} venda(s) · </span><strong>{brl(o.revenue)}</strong></span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      )}

      <NewSaleModal open={newOpen} onClose={() => setNewOpen(false)} onSaved={reload} products={products.data ?? []} />
      <SaleDetailModal sale={detail} onClose={() => setDetail(null)} onChanged={reload} />
    </div>
  );
}
