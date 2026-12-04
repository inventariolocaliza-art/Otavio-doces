import { useEffect, useMemo, useState } from 'react';
import { useUrlAction } from '@/hooks/useUrlAction';
import { Plus, Trash2, TrendingDown, Undo2, PieChart as PieIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Product, WasteRecord } from '@/lib/types';
import { WASTE_REASONS, label } from '@/lib/constants';
import { brl, fmtDate, num, parseNum, todaySP } from '@/lib/format';
import { periodRange } from '@/lib/periods';
import { useFetch } from '@/hooks/useFetch';
import { useProducts, useProductOptions } from '@/hooks/useLookups';
import { useUI } from '@/contexts/UIContext';
import { Badge, Card, StatCard, StatusBadge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, NumberInput, Select, Textarea } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { Combobox, PageHeader, PeriodFilter } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';
import { CHART_COLORS, ChartTooltip, compactBRL } from '@/components/charts';

const SOURCE_LABEL: Record<string, string> = { manual: 'Registro manual', feira: 'Feira', devolucao: 'Devolução' };

export default function DesperdiciosPage() {
  const { toast, confirm } = useUI();
  const [period, setPeriod] = useState(periodRange('mes'));
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState(false);
  useUrlAction({ acao: () => setOpen(true) });
  const products = useProducts();
  const records = useFetch(async () => {
    let q = supabase.from('waste_records').select('*, products(name)').gte('waste_date', period.start).lte('waste_date', period.end)
      .order('waste_date', { ascending: false }).order('created_at', { ascending: false });
    if (reason) q = q.eq('reason', reason);
    return must(await q) as WasteRecord[];
  }, [period.start, period.end, reason]);

  const active = (records.data ?? []).filter((r) => r.status === 'ativo');
  const total = active.reduce((s, r) => s + Number(r.estimated_loss), 0);
  const byReason = useMemo(() => {
    const m = new Map<string, number>();
    active.forEach((r) => m.set(r.reason, (m.get(r.reason) ?? 0) + Number(r.estimated_loss)));
    return [...m.entries()].map(([k, v]) => ({ reason: k, value: Math.round(v * 100) / 100 })).sort((a, b) => b.value - a.value);
  }, [active]);
  const byProduct = useMemo(() => {
    const m = new Map<string, number>();
    active.forEach((r) => m.set(r.products?.name ?? '?', (m.get(r.products?.name ?? '?') ?? 0) + Number(r.estimated_loss)));
    return [...m.entries()].map(([k, v]) => ({ name: k, value: Math.round(v * 100) / 100 })).sort((a, b) => b.value - a.value).slice(0, 8);
  }, [active]);

  async function reverse(r: WasteRecord) {
    const why = await confirm({
      title: 'Estornar registro de perda',
      message: `A quantidade (${num(r.quantity)} ${r.unit} de ${r.products?.name}) voltará ao estoque. Use apenas para corrigir lançamentos incorretos.`,
      reason: { label: 'Motivo do estorno', required: true },
      confirmLabel: 'Estornar',
      danger: true,
    });
    if (why === null) return;
    try {
      await rpc('waste_reverse', { p_id: r.id, p_reason: why });
      toast.success('Registro estornado.');
      records.reload();
      products.reload();
    } catch (e) { toast.error(e); }
  }

  return (
    <div>
      <PageHeader title="Desperdícios" subtitle="Registro e análise de perdas de produtos e ingredientes"
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Registrar perda</Button>} />
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <PeriodFilter value={period} onChange={setPeriod} />
        <Select value={reason} onChange={(e) => setReason(e.target.value)} options={WASTE_REASONS} placeholder="Todos os motivos" wrapClassName="lg:w-60" />
      </div>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Prejuízo estimado" value={brl(total)} icon={TrendingDown} highlight />
        <StatCard label="Registros" value={active.length} icon={Trash2} tone="red" />
        <StatCard label="Principal motivo" value={byReason[0] ? label(WASTE_REASONS, byReason[0].reason) : '—'} icon={PieIcon} tone="amber" />
      </div>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Card title="Perdas por motivo">
          {byReason.length === 0 ? <p className="py-10 text-center text-sm text-gray-500">Nenhuma perda no período.</p> : (
            <div className="h-64">
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={byReason} dataKey="value" nameKey="reason" innerRadius={55} outerRadius={90} paddingAngle={2}
                    label={({ payload }) => label(WASTE_REASONS, payload.reason)} labelLine={false} fontSize={11}>
                    {byReason.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Pie>
                  <Tooltip content={<ChartTooltip labelMap={(v) => label(WASTE_REASONS, String(v))} />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card title="Produtos com mais perdas">
          {byProduct.length === 0 ? <p className="py-10 text-center text-sm text-gray-500">Nenhuma perda no período.</p> : (
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={byProduct} layout="vertical" margin={{ left: 10, right: 16 }}>
                  <CartesianGrid strokeDasharray="4 6" horizontal={false} stroke="rgba(41,59,49,0.08)" />
                  <XAxis tickLine={false} axisLine={false} type="number" tickFormatter={compactBRL} />
                  <YAxis tickLine={false} axisLine={false} type="category" dataKey="name" width={120} tick={{ fontSize: 11 }} />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="value" name="Prejuízo" fill={CHART_COLORS[1]} radius={[8, 8, 8, 8]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <Card padded={false} title="Registros">
        <DataTable rows={records.data} loading={records.loading} error={records.error} rowKey={(r) => r.id} empty="Nenhum registro no período."
          rowClassName={(r) => (r.status === 'estornado' ? 'opacity-50' : '')}
          columns={[
            { key: 'd', header: 'Data', render: (r) => fmtDate(r.waste_date) },
            { key: 'p', header: 'Produto', render: (r) => <span className="font-medium">{r.products?.name}</span> },
            { key: 'q', header: 'Qtd.', align: 'right', render: (r) => `${num(r.quantity)} ${r.unit}` },
            { key: 'm', header: 'Motivo', render: (r) => <div><p className="text-sm">{label(WASTE_REASONS, r.reason)}</p>{r.reason_detail && <p className="text-xs text-gray-500">{r.reason_detail}</p>}</div> },
            { key: 'o', header: 'Origem', hideOnMobile: true, render: (r) => <Badge tone={r.source_type === 'manual' ? 'neutral' : 'gold'}>{SOURCE_LABEL[r.source_type]}</Badge> },
            { key: 'r', header: 'Responsável', hideOnMobile: true, render: (r) => r.responsible ?? '—' },
            { key: 'v', header: 'Prejuízo', align: 'right', render: (r) => <span className="tabular-nums font-semibold text-red-600">{brl(r.estimated_loss)}</span> },
            { key: 's', header: 'Status', hideOnMobile: true, render: (r) => <StatusBadge status={r.status} /> },
            { key: 'a', header: '', align: 'right', render: (r) => r.status === 'ativo' && r.source_type === 'manual' ? (
              <Button size="icon" variant="ghost" title="Estornar" onClick={() => reverse(r)}><Undo2 className="h-4 w-4" /></Button>) : null },
          ]} />
      </Card>
      <p className="mt-3 text-xs text-gray-500">
        O prejuízo é calculado pelo custo médio do item. Ele reduz o lucro estimado, mas não gera nova despesa no financeiro — o custo do insumo já foi lançado na compra.
      </p>

      <WasteForm open={open} onClose={() => setOpen(false)} products={products.data ?? []} onSaved={() => { records.reload(); products.reload(); }} />
    </div>
  );
}

function WasteForm({ open, onClose, products, onSaved }: { open: boolean; onClose: () => void; products: Product[]; onSaved: () => void }) {
  const { toast, withStock } = useUI();
  const options = useProductOptions(products);
  const [f, setF] = useState({ product_id: '', quantity: '', reason: 'vencido', reason_detail: '', waste_date: todaySP(), responsible: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF({ product_id: '', quantity: '', reason: 'vencido', reason_detail: '', waste_date: todaySP(), responsible: '' }); setErrors({}); } }, [open]);
  const p = products.find((x) => x.id === f.product_id);
  const q = parseNum(f.quantity);

  async function save() {
    const e: Record<string, string> = {};
    if (!f.product_id) e.product_id = 'Selecione o produto ou ingrediente.';
    if (Number.isNaN(q) || q <= 0) e.quantity = 'Informe a quantidade perdida.';
    if (f.reason === 'outros' && !f.reason_detail.trim()) e.reason_detail = 'Descreva o motivo.';
    if (!f.waste_date) e.waste_date = 'Informe a data.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await withStock((allow) => rpc('waste_register', { p: { ...f, quantity: q }, p_allow_negative: allow }));
      if (r === undefined) return;
      toast.success('Perda registrada e baixada do estoque.');
      onSaved();
      onClose();
    } catch (err) { toast.error(err); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="Registrar perda" size="md"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Registrar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Combobox label="Produto ou ingrediente *" value={f.product_id} onChange={(v) => setF({ ...f, product_id: v })} options={options} error={errors.product_id} className="sm:col-span-2" />
        <NumberInput label="Quantidade perdida *" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} suffix={p?.unit} error={errors.quantity}
          hint={p ? `Saldo atual: ${num(p.current_qty)} ${p.unit}` : undefined} />
        <Input label="Unidade de medida" value={p?.unit ?? '—'} disabled />
        <Select label="Motivo *" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} options={WASTE_REASONS} />
        <Input label="Data *" type="date" value={f.waste_date} onChange={(e) => setF({ ...f, waste_date: e.target.value })} error={errors.waste_date} />
        <Input label="Responsável" value={f.responsible} onChange={(e) => setF({ ...f, responsible: e.target.value })} wrapClassName="sm:col-span-2" />
        <Textarea label={f.reason === 'outros' ? 'Descrição do motivo *' : 'Detalhes'} value={f.reason_detail} onChange={(e) => setF({ ...f, reason_detail: e.target.value })}
          error={errors.reason_detail} rows={2} wrapClassName="sm:col-span-2" />
        <div className="rounded-xl bg-red-50 p-3 text-sm text-red-800 sm:col-span-2">
          Prejuízo estimado: <strong>{brl(p && !Number.isNaN(q) ? q * p.avg_cost : 0)}</strong>
          {p && <span className="text-xs"> (custo médio {brl(p.avg_cost)}/{p.unit})</span>}
        </div>
      </div>
    </Modal>
  );
}
