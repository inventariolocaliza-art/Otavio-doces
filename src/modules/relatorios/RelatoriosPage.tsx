import { useMemo, useState } from 'react';
import { FileDown, FileSpreadsheet, ChevronRight, Lock } from 'lucide-react';
import { rpc, supabase, must } from '@/lib/supabase';
import type { FairResult, Product } from '@/lib/types';
import { PRODUCT_KINDS, SALE_ORIGINS, WASTE_REASONS, label } from '@/lib/constants';
import { brl, fmtDate, fmtMonth, monthName, num, pct, todaySP } from '@/lib/format';
import { periodRange, type Period } from '@/lib/periods';
import { exportExcel, exportPDF, type ExportColumn } from '@/lib/export';
import { useFetch } from '@/hooks/useFetch';
import { useAuth } from '@/contexts/AuthContext';
import { useUI } from '@/contexts/UIContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageHeader, PeriodFilter, Spinner } from '@/components/ui/Misc';
import { Select } from '@/components/ui/Field';

type Row = Record<string, any>;
interface ReportDef {
  id: string;
  title: string;
  group: string;
  description: string;
  period?: boolean;
  year?: boolean;
  payroll?: boolean;
  load: (p: Period, year: number) => Promise<Row[]>;
  columns: ExportColumn<Row>[];
  totals?: (rows: Row[]) => (string | number)[];
}

const money = (k: string, header: string): ExportColumn<Row> => ({ header, value: (r) => brl(r[k]), raw: (r) => Number(r[k] ?? 0), align: 'right' });
const qtyCol = (k: string, header: string, unitKey?: string): ExportColumn<Row> => ({
  header, value: (r) => `${num(r[k])}${unitKey && r[unitKey] ? ' ' + r[unitKey] : ''}`, raw: (r) => Number(r[k] ?? 0), align: 'right',
});
const sum = (rows: Row[], k: string) => rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);

const REPORTS: ReportDef[] = [
  {
    id: 'vendas_produto', group: 'Vendas', title: 'Vendas por produto', description: 'Quantidade, faturamento, custo e lucro de cada produto vendido.', period: true,
    load: (p) => rpc('rpt_sales_by_product', { p_start: p.start, p_end: p.end }),
    columns: [{ header: 'Produto', value: (r) => r.product_name }, qtyCol('quantity', 'Quantidade', 'unit'), money('revenue', 'Faturamento'), money('cmv', 'Custo (CMV)'), money('profit', 'Lucro bruto'),
      { header: 'Margem', value: (r) => pct(r.margin), raw: (r) => r.margin, align: 'right' }],
    totals: (rows) => ['Total', '', brl(sum(rows, 'revenue')), brl(sum(rows, 'cmv')), brl(sum(rows, 'profit')), sum(rows, 'revenue') ? pct((sum(rows, 'profit') / sum(rows, 'revenue')) * 100) : '—'],
  },
  {
    id: 'lucro_produto', group: 'Vendas', title: 'Lucro por produto', description: 'Ranking de rentabilidade: quais produtos dão mais lucro.', period: true,
    load: async (p) => ((await rpc<Row[]>('rpt_sales_by_product', { p_start: p.start, p_end: p.end })) ?? []).sort((a, b) => b.profit - a.profit),
    columns: [{ header: 'Produto', value: (r) => r.product_name }, money('profit', 'Lucro bruto'), { header: 'Margem', value: (r) => pct(r.margin), raw: (r) => r.margin, align: 'right' },
      money('revenue', 'Faturamento'), qtyCol('quantity', 'Qtd. vendida', 'unit'),
      { header: 'Lucro por unidade', value: (r) => brl(r.quantity ? r.profit / r.quantity : 0), raw: (r) => (r.quantity ? r.profit / r.quantity : 0), align: 'right' }],
    totals: (rows) => ['Total', brl(sum(rows, 'profit')), '', brl(sum(rows, 'revenue')), '', ''],
  },
  {
    id: 'faturamento_origem', group: 'Vendas', title: 'Faturamento por origem', description: 'Doceria, encomendas, delivery e feiras.', period: true,
    load: (p) => rpc('rpt_sales_by_origin', { p_start: p.start, p_end: p.end }),
    columns: [{ header: 'Origem', value: (r) => label(SALE_ORIGINS, r.origin) }, { header: 'Vendas', value: (r) => r.sales_count, align: 'right' }, money('revenue', 'Faturamento'),
      { header: 'Ticket médio', value: (r) => brl(r.sales_count ? r.revenue / r.sales_count : 0), raw: (r) => (r.sales_count ? r.revenue / r.sales_count : 0), align: 'right' }],
    totals: (rows) => ['Total', sum(rows, 'sales_count'), brl(sum(rows, 'revenue')), ''],
  },
  {
    id: 'faturamento_mensal', group: 'Financeiro', title: 'Faturamento e resultado mensal', description: 'Faturamento, custos, despesas e lucro mês a mês.', period: true,
    load: (p) => rpc('rpt_monthly', { p_start: p.start, p_end: p.end }),
    columns: [{ header: 'Mês', value: (r) => fmtMonth(r.month) }, money('revenue', 'Faturamento'), money('cmv', 'CMV'), money('waste', 'Perdas'), money('opex', 'Despesas operac.'),
      money('other_income', 'Outras receitas'), money('net_profit', 'Lucro líquido')],
    totals: (rows) => ['Total', ...['revenue', 'cmv', 'waste', 'opex', 'other_income', 'net_profit'].map((k) => brl(sum(rows, k)))],
  },
  {
    id: 'comparativo', group: 'Financeiro', title: 'Comparativo de faturamento', description: 'Faturamento mensal do ano comparado ao ano anterior.', year: true,
    load: (_p, y) => rpc('rpt_revenue_comparison', { p_year: y }),
    columns: [{ header: 'Mês', value: (r) => monthName(r.month) }, money('current_year', 'Ano selecionado'), money('previous_year', 'Ano anterior'),
      { header: 'Variação', value: (r) => (r.variation === null ? '—' : `${r.variation > 0 ? '+' : ''}${pct(r.variation)}`), raw: (r) => r.variation, align: 'right' }],
    totals: (rows) => ['Total', brl(sum(rows, 'current_year')), brl(sum(rows, 'previous_year')),
      sum(rows, 'previous_year') ? pct(((sum(rows, 'current_year') - sum(rows, 'previous_year')) / sum(rows, 'previous_year')) * 100) : '—'],
  },
  {
    id: 'despesas_categoria', group: 'Financeiro', title: 'Despesas por categoria', description: 'Total de despesas lançadas por categoria (competência).', period: true,
    load: (p) => rpc('rpt_expenses_by_category', { p_start: p.start, p_end: p.end }),
    columns: [{ header: 'Categoria', value: (r) => r.category }, { header: 'Tipo', value: (r) => (r.operational ? 'Operacional' : 'Estoque / não operacional') },
      { header: 'Lançamentos', value: (r) => r.entries, align: 'right' }, money('total', 'Total')],
    totals: (rows) => ['Total', '', sum(rows, 'entries'), brl(sum(rows, 'total'))],
  },
  {
    id: 'fluxo_caixa', group: 'Financeiro', title: 'Fluxo de caixa', description: 'Entradas e saídas efetivas por dia e saldo acumulado.', period: true,
    load: async (p) => ((await rpc<Row[]>('rpt_cash_flow', { p_start: p.start, p_end: p.end })) ?? []).filter((r) => r.inflow || r.outflow),
    columns: [{ header: 'Dia', value: (r) => fmtDate(r.day) }, money('inflow', 'Entradas'), money('outflow', 'Saídas'), money('net', 'Resultado do dia'), money('balance', 'Saldo')],
    totals: (rows) => ['Total', brl(sum(rows, 'inflow')), brl(sum(rows, 'outflow')), brl(sum(rows, 'net')), ''],
  },
  {
    id: 'estoque_atual', group: 'Estoque e compras', title: 'Estoque atual', description: 'Saldo, custo médio e valor de todos os itens ativos.',
    load: async () => (must(await supabase.from('products').select('*, product_categories(name)').eq('active', true).order('kind').order('name')) as Product[]) as unknown as Row[],
    columns: [{ header: 'Produto', value: (r) => r.name }, { header: 'Tipo', value: (r) => label(PRODUCT_KINDS, r.kind) }, { header: 'Categoria', value: (r) => r.product_categories?.name ?? '—' },
      qtyCol('current_qty', 'Saldo', 'unit'), qtyCol('min_qty', 'Mínimo'), money('avg_cost', 'Custo médio'),
      { header: 'Valor total', value: (r) => brl(Math.max(0, r.current_qty) * r.avg_cost), raw: (r) => Math.max(0, r.current_qty) * r.avg_cost, align: 'right' },
      { header: 'Validade', value: (r) => fmtDate(r.expiry_date) }],
    totals: (rows) => ['Total', '', '', '', '', '', brl(rows.reduce((s, r) => s + Math.max(0, r.current_qty) * r.avg_cost, 0)), ''],
  },
  {
    id: 'compras_fornecedor', group: 'Estoque e compras', title: 'Compras por fornecedor', description: 'Volume comprado de cada fornecedor (compras confirmadas).', period: true,
    load: (p) => rpc('rpt_purchases_by_supplier', { p_start: p.start, p_end: p.end }),
    columns: [{ header: 'Fornecedor', value: (r) => r.supplier_name }, { header: 'Compras', value: (r) => r.purchases, align: 'right' }, money('total', 'Total comprado'),
      { header: 'Última compra', value: (r) => fmtDate(r.last_purchase) }],
    totals: (rows) => ['Total', sum(rows, 'purchases'), brl(sum(rows, 'total')), ''],
  },
  {
    id: 'custo_producao', group: 'Produção e perdas', title: 'Custo de produção', description: 'Quantidade produzida e custo real por produto.', period: true,
    load: (p) => rpc('rpt_production', { p_start: p.start, p_end: p.end }),
    columns: [{ header: 'Produto', value: (r) => r.product_name }, { header: 'Ordens', value: (r) => r.orders, align: 'right' }, qtyCol('planned', 'Planejado', 'unit'),
      qtyCol('produced', 'Produzido', 'unit'), money('total_cost', 'Custo total'), money('avg_unit_cost', 'Custo médio/unid.')],
    totals: (rows) => ['Total', sum(rows, 'orders'), '', '', brl(sum(rows, 'total_cost')), ''],
  },
  {
    id: 'desperdicios', group: 'Produção e perdas', title: 'Desperdícios', description: 'Perdas por produto e motivo, com prejuízo estimado.', period: true,
    load: (p) => rpc('rpt_waste', { p_start: p.start, p_end: p.end }),
    columns: [{ header: 'Produto', value: (r) => r.product_name }, { header: 'Motivo', value: (r) => label(WASTE_REASONS, r.reason) }, { header: 'Registros', value: (r) => r.records, align: 'right' },
      qtyCol('quantity', 'Quantidade', 'unit'), money('loss', 'Prejuízo')],
    totals: (rows) => ['Total', '', sum(rows, 'records'), '', brl(sum(rows, 'loss'))],
  },
  {
    id: 'feiras', group: 'Feiras', title: 'Resultado das feiras', description: 'Faturamento, custos, despesas, lucro e margem de cada feira.', period: true,
    load: async (p) => must(await supabase.from('v_fair_results').select('*').gte('fair_date', p.start).lte('fair_date', p.end).order('fair_date', { ascending: false })) as FairResult[] as unknown as Row[],
    columns: [{ header: 'Feira', value: (r) => r.name }, { header: 'Data', value: (r) => fmtDate(r.fair_date) }, { header: 'Situação', value: (r) => (r.status === 'encerrada' ? 'Encerrada' : r.status === 'em_andamento' ? 'Em andamento' : r.status) },
      { header: 'Vendido/levado', value: (r) => `${num(r.total_sold)}/${num(r.total_sent)}`, align: 'right' }, money('revenue', 'Faturamento'), money('cmv', 'CMV'),
      money('expenses', 'Despesas'), money('loss_cost', 'Perdas'), money('profit', 'Lucro'), { header: 'Margem', value: (r) => pct(r.margin), raw: (r) => r.margin, align: 'right' }],
    totals: (rows) => ['Total', '', '', '', ...['revenue', 'cmv', 'expenses', 'loss_cost', 'profit'].map((k) => brl(sum(rows, k))), ''],
  },
  {
    id: 'folha', group: 'Funcionários', title: 'Folha de pagamento', description: 'Bruto, descontos, líquido e pagamentos por funcionário.', period: true, payroll: true,
    load: (p) => rpc('rpt_payroll', { p_start: p.start, p_end: p.end }),
    columns: [{ header: 'Funcionário', value: (r) => r.employee_name }, { header: 'Cargo', value: (r) => r.role_title ?? '—' }, money('gross', 'Bruto'), money('discounts', 'Descontos'),
      money('net', 'Líquido'), money('paid', 'Pago'), money('pending', 'A pagar')],
    totals: (rows) => ['Total', '', ...['gross', 'discounts', 'net', 'paid', 'pending'].map((k) => brl(sum(rows, k)))],
  },
];

export default function RelatoriosPage() {
  const { canPayroll, hasModule } = useAuth();
  const { toast } = useUI();
  const available = REPORTS.filter((r) => !r.payroll || canPayroll);
  const [current, setCurrent] = useState<ReportDef>(available[0]);
  const [period, setPeriod] = useState(periodRange('mes'));
  const currentYear = Number(todaySP().slice(0, 4));
  const [year, setYear] = useState(currentYear);
  const [exporting, setExporting] = useState<'pdf' | 'xlsx' | null>(null);

  const data = useFetch(() => current.load(period, year), [current.id, period.start, period.end, year]);
  const rows = data.data ?? [];
  const groups = useMemo(() => [...new Set(available.map((r) => r.group))], [available]);
  const subtitle = current.year ? `Ano ${year} × ${year - 1}` : current.period ? `Período: ${fmtDate(period.start)} a ${fmtDate(period.end)}` : `Posição em ${fmtDate(todaySP())}`;

  async function doExport(kind: 'pdf' | 'xlsx') {
    if (!rows.length) return toast.warning('Não há dados para exportar.');
    setExporting(kind);
    try {
      if (kind === 'pdf') await exportPDF({ title: current.title, subtitle, columns: current.columns, rows, totals: current.totals?.(rows) });
      else await exportExcel({ title: `${current.title} ${subtitle}`, columns: current.columns, rows, sheet: current.title });
    } catch (e) { toast.error(e); } finally { setExporting(null); }
  }

  return (
    <div>
      <PageHeader title="Relatórios" subtitle="Informações consolidadas com exportação em PDF e Excel" />
      <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
        <Card padded={false} className="h-fit">
          <nav className="p-2">
            {groups.map((g) => (
              <div key={g} className="mb-2">
                <p className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-gray-400">{g}</p>
                {available.filter((r) => r.group === g).map((r) => (
                  <button key={r.id} onClick={() => setCurrent(r)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${current.id === r.id ? 'bg-forest text-gold' : 'text-gray-700 hover:bg-forest-50'}`}>
                    <span className="flex items-center gap-1.5">{r.payroll && <Lock className="h-3 w-3" />}{r.title}</span>
                    <ChevronRight className="h-4 w-4 opacity-50" />
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </Card>
        <div className="min-w-0 space-y-4">
          <Card title={current.title} subtitle={current.description}
            actions={
              <>
                <Button size="sm" variant="outline" icon={<FileDown className="h-4 w-4" />} loading={exporting === 'pdf'} onClick={() => doExport('pdf')}>PDF</Button>
                <Button size="sm" variant="outline" icon={<FileSpreadsheet className="h-4 w-4" />} loading={exporting === 'xlsx'} onClick={() => doExport('xlsx')}>Excel</Button>
              </>
            }>
            {current.period && <PeriodFilter value={period} onChange={setPeriod} />}
            {current.year && (
              <Select value={String(year)} onChange={(e) => setYear(Number(e.target.value))} wrapClassName="w-36"
                options={[0, 1, 2, 3, 4].map((d) => ({ value: String(currentYear - d), label: String(currentYear - d) }))} />
            )}
            {!current.period && !current.year && <p className="text-sm text-gray-500">{subtitle}</p>}
            {(current.id === 'faturamento_mensal' || current.id === 'despesas_categoria') && !hasModule('financeiro') && (
              <p className="mt-2 text-xs text-amber-700">Seu usuário não tem acesso ao Financeiro: valores de despesas podem não aparecer.</p>
            )}
          </Card>
          <Card padded={false}>
            {data.loading ? <Spinner /> : data.error ? <p className="p-6 text-sm text-red-600">{data.error}</p> : rows.length === 0 ? (
              <p className="p-10 text-center text-sm text-gray-500">Nenhum dado para o filtro selecionado.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-forest/10 bg-white/30">
                    {current.columns.map((c) => <th key={c.header} className={`whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-forest-400 ${c.align === 'right' ? 'text-right' : 'text-left'}`}>{c.header}</th>)}
                  </tr></thead>
                  <tbody className="divide-y divide-gray-50">
                    {rows.map((r, i) => (
                      <tr key={i} className="hover:bg-gray-50/60">
                        {current.columns.map((c) => <td key={c.header} className={`whitespace-nowrap px-4 py-2.5 tabular-nums ${c.align === 'right' ? 'text-right' : ''}`}>{c.value(r)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                  {current.totals && (
                    <tfoot className="border-t border-forest/10 bg-white/40 font-semibold text-forest">
                      <tr>{current.totals(rows).map((t, i) => <td key={i} className={`whitespace-nowrap px-4 py-2.5 tabular-nums ${current.columns[i]?.align === 'right' ? 'text-right' : ''}`}>{t}</td>)}</tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
