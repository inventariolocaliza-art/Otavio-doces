import { useEffect, useState } from 'react';
import { useUrlAction } from '@/hooks/useUrlAction';
import { useNavigate } from 'react-router-dom';
import { Plus, FileUp, Pencil, History, Truck, ShoppingCart, Receipt } from 'lucide-react';
import { supabase, must } from '@/lib/supabase';
import type { Purchase, Supplier } from '@/lib/types';
import { PAYMENT_METHODS, label } from '@/lib/constants';
import { brl, fmtDate } from '@/lib/format';
import { periodRange } from '@/lib/periods';
import { useFetch } from '@/hooks/useFetch';
import { useSuppliers } from '@/hooks/useLookups';
import { useUI } from '@/contexts/UIContext';
import { Card, StatCard, StatusBadge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { PageHeader, PeriodFilter, SearchInput, Tabs } from '@/components/ui/Misc';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

type Tab = 'compras' | 'fornecedores';

export default function ComprasPage() {
  const [tab, setTab] = useState<Tab>('compras');
  useUrlAction({ aba: (v) => (v === 'compras' || v === 'fornecedores') && setTab(v) });
  return (
    <div>
      <PageHeader title="Compras" subtitle="Registro de compras, fornecedores e histórico" actions={<PurchaseActions />} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'compras', label: 'Compras' }, { value: 'fornecedores', label: 'Fornecedores' }]} />
      {tab === 'compras' ? <PurchasesList /> : <SuppliersTab />}
    </div>
  );
}

function PurchaseActions() {
  const nav = useNavigate();
  return (
    <>
      <Button variant="outline" icon={<FileUp className="h-4 w-4" />} onClick={() => nav('/compras/nova?xml=1')}>Importar XML da NF-e</Button>
      <Button icon={<Plus className="h-4 w-4" />} onClick={() => nav('/compras/nova')}>Nova compra</Button>
    </>
  );
}

function PurchasesList() {
  const nav = useNavigate();
  const [period, setPeriod] = useState(periodRange('mes'));
  const [status, setStatus] = useState('');
  const [supplier, setSupplier] = useState('');
  const suppliers = useSuppliers();
  const { data, loading, error } = useFetch(async () => {
    let q = supabase.from('purchases').select('*, suppliers(name)').gte('purchase_date', period.start).lte('purchase_date', period.end)
      .order('purchase_date', { ascending: false }).order('purchase_number', { ascending: false });
    if (status) q = q.eq('status', status);
    if (supplier) q = q.eq('supplier_id', supplier);
    return must(await q) as Purchase[];
  }, [period.start, period.end, status, supplier]);

  const confirmed = (data ?? []).filter((p) => p.status === 'confirmada');
  const total = confirmed.reduce((s, p) => s + Number(p.total), 0);
  const pending = confirmed.filter((p) => !p.is_paid).reduce((s, p) => s + Number(p.total), 0);

  return (
    <>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Compras confirmadas" value={confirmed.length} icon={ShoppingCart} tone="forest" />
        <StatCard label="Total comprado" value={brl(total)} icon={Receipt} highlight />
        <StatCard label="A pagar (do período)" value={brl(pending)} icon={Truck} tone={pending > 0 ? 'amber' : 'green'} />
      </div>
      <Card padded={false}>
        <div className="flex flex-col gap-3 border-b border-gray-100 p-4 xl:flex-row xl:items-center xl:justify-between">
          <PeriodFilter value={period} onChange={setPeriod} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Todos os fornecedores"
              options={(suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name }))} wrapClassName="sm:w-56" />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Todos os status"
              options={[{ value: 'rascunho', label: 'Rascunho' }, { value: 'confirmada', label: 'Confirmada' }, { value: 'cancelada', label: 'Cancelada' }]} wrapClassName="sm:w-44" />
          </div>
        </div>
        <DataTable
          rows={data}
          loading={loading}
          error={error}
          rowKey={(p) => p.id}
          onRowClick={(p) => nav(`/compras/${p.id}`)}
          empty="Nenhuma compra no período."
          columns={[
            { key: 'n', header: 'Nº', render: (p) => <span className="font-mono text-xs text-gray-500">#{p.purchase_number}</span> },
            { key: 'd', header: 'Data', render: (p) => fmtDate(p.purchase_date) },
            { key: 's', header: 'Fornecedor', render: (p) => <span className="font-medium">{p.suppliers?.name ?? 'Sem fornecedor'}</span> },
            { key: 'nf', header: 'Nota', hideOnMobile: true, render: (p) => p.invoice_number ?? '—' },
            { key: 'pm', header: 'Pagamento', hideOnMobile: true, render: (p) => <span className="text-xs">{label(PAYMENT_METHODS, p.payment_method)}{p.status === 'confirmada' && (p.is_paid ? ' · pago' : ` · vence ${fmtDate(p.due_date ?? p.purchase_date)}`)}</span> },
            { key: 't', header: 'Total', align: 'right', render: (p) => <span className="tabular-nums font-semibold">{brl(p.status === 'rascunho' ? null : p.total)}</span> },
            { key: 'st', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
          ]}
        />
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------
const emptySupplier = { name: '', trade_name: '', document: '', phone: '', email: '', contact_name: '', address: '', notes: '', active: true };

export function SupplierForm({ open, onClose, supplier, onSaved }: {
  open: boolean; onClose: () => void; supplier: Supplier | null; onSaved: (s: Supplier) => void;
}) {
  const { toast } = useUI();
  const [f, setF] = useState(emptySupplier);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setErr(null);
      setF(supplier ? {
        name: supplier.name, trade_name: supplier.trade_name ?? '', document: supplier.document ?? '', phone: supplier.phone ?? '',
        email: supplier.email ?? '', contact_name: supplier.contact_name ?? '', address: supplier.address ?? '', notes: supplier.notes ?? '',
        active: supplier.active,
      } : emptySupplier);
    }
  }, [open, supplier]);
  const set = (k: keyof typeof emptySupplier, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));

  async function save() {
    if (f.name.trim().length < 2) return setErr('Informe o nome do fornecedor.');
    const doc = f.document.replace(/\D/g, '');
    if (doc && doc.length !== 11 && doc.length !== 14) return setErr('CPF deve ter 11 dígitos e CNPJ 14 dígitos.');
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) return setErr('E-mail inválido.');
    setBusy(true);
    const payload = {
      name: f.name.trim(), trade_name: f.trade_name.trim() || null, document: doc || null, phone: f.phone.trim() || null,
      email: f.email.trim() || null, contact_name: f.contact_name.trim() || null, address: f.address.trim() || null,
      notes: f.notes.trim() || null, active: f.active,
    };
    const res = supplier
      ? await supabase.from('suppliers').update(payload).eq('id', supplier.id).select().single()
      : await supabase.from('suppliers').insert(payload).select().single();
    setBusy(false);
    if (res.error) return toast.error(res.error);
    toast.success('Fornecedor salvo.');
    onSaved(res.data as Supplier);
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={supplier ? 'Editar fornecedor' : 'Novo fornecedor'} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Razão social / Nome *" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus />
        <Input label="Nome fantasia" value={f.trade_name} onChange={(e) => set('trade_name', e.target.value)} />
        <Input label="CNPJ / CPF" value={f.document} onChange={(e) => set('document', e.target.value)} placeholder="Somente números" />
        <Input label="Telefone" value={f.phone} onChange={(e) => set('phone', e.target.value)} />
        <Input label="E-mail" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} />
        <Input label="Pessoa de contato" value={f.contact_name} onChange={(e) => set('contact_name', e.target.value)} />
        <Input label="Endereço" value={f.address} onChange={(e) => set('address', e.target.value)} wrapClassName="sm:col-span-2" />
        <Textarea label="Observações" value={f.notes} onChange={(e) => set('notes', e.target.value)} wrapClassName="sm:col-span-2" rows={2} />
        {supplier && <Checkbox label="Fornecedor ativo" checked={f.active} onChange={(v) => set('active', v)} />}
      </div>
      {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    </Modal>
  );
}

function SuppliersTab() {
  const nav = useNavigate();
  const suppliers = useSuppliers();
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<Supplier | null>(null);
  const [open, setOpen] = useState(false);
  const [hist, setHist] = useState<Supplier | null>(null);
  const history = useFetch(async () => {
    if (!hist) return [];
    return must(await supabase.from('purchases').select('*').eq('supplier_id', hist.id).order('purchase_date', { ascending: false })) as Purchase[];
  }, [hist?.id]);

  const rows = (suppliers.data ?? []).filter((s) => {
    const q = search.toLowerCase();
    return !q || s.name.toLowerCase().includes(q) || (s.document ?? '').includes(q) || (s.trade_name ?? '').toLowerCase().includes(q);
  });

  return (
    <Card padded={false}>
      <div className="flex flex-col gap-3 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput value={search} onChange={setSearch} placeholder="Nome ou CNPJ..." className="sm:max-w-xs sm:flex-1" />
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => { setEdit(null); setOpen(true); }}>Novo fornecedor</Button>
      </div>
      <DataTable
        rows={rows}
        loading={suppliers.loading}
        error={suppliers.error}
        rowKey={(s) => s.id}
        empty="Nenhum fornecedor cadastrado."
        rowClassName={(s) => (s.active ? '' : 'opacity-50')}
        columns={[
          { key: 'n', header: 'Fornecedor', render: (s) => <div><p className="font-medium">{s.name}</p>{s.trade_name && <p className="text-xs text-gray-500">{s.trade_name}</p>}</div> },
          { key: 'd', header: 'CNPJ/CPF', hideOnMobile: true, render: (s) => <span className="font-mono text-xs">{s.document ?? '—'}</span> },
          { key: 'c', header: 'Contato', hideOnMobile: true, render: (s) => <span className="text-xs">{[s.contact_name, s.phone, s.email].filter(Boolean).join(' · ') || '—'}</span> },
          {
            key: 'a', header: '', align: 'right',
            render: (s) => (
              <div className="flex justify-end gap-1">
                <Button size="sm" variant="subtle" icon={<History className="h-3.5 w-3.5" />} onClick={() => setHist(s)}>Histórico</Button>
                <Button size="icon" variant="ghost" onClick={() => { setEdit(s); setOpen(true); }} title="Editar"><Pencil className="h-4 w-4" /></Button>
              </div>
            ),
          },
        ]}
      />
      <SupplierForm open={open} onClose={() => setOpen(false)} supplier={edit} onSaved={() => suppliers.reload()} />
      <Modal open={!!hist} onClose={() => setHist(null)} title={`Compras — ${hist?.name ?? ''}`} size="lg">
        <DataTable
          rows={history.data}
          loading={history.loading}
          rowKey={(p) => p.id}
          onRowClick={(p) => nav(`/compras/${p.id}`)}
          empty="Nenhuma compra registrada com este fornecedor."
          columns={[
            { key: 'n', header: 'Nº', render: (p) => `#${p.purchase_number}` },
            { key: 'd', header: 'Data', render: (p) => fmtDate(p.purchase_date) },
            { key: 't', header: 'Total', align: 'right', render: (p) => brl(p.total) },
            { key: 's', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
          ]}
          footer={
            <tr>
              <td className="px-4 py-2" colSpan={2}>Total confirmado</td>
              <td className="px-4 py-2 text-right">{brl((history.data ?? []).filter((p) => p.status === 'confirmada').reduce((s, p) => s + Number(p.total), 0))}</td>
              <td />
            </tr>
          }
        />
      </Modal>
    </Card>
  );
}
