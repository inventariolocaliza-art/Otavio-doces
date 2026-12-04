import { useEffect, useMemo, useState } from 'react';
import { Plus, FileCode, FileText, Send, RefreshCw, Ban, ShieldAlert, ShieldCheck, Info } from 'lucide-react';
import { supabase, must } from '@/lib/supabase';
import type { Invoice, Purchase, Sale } from '@/lib/types';
import { INVOICE_STATUS, label } from '@/lib/constants';
import { brl, fmtDate, fmtDateTime, parseNum, todaySP, toInput } from '@/lib/format';
import { periodRange } from '@/lib/periods';
import { parseNfeXml } from '@/lib/nfe';
import { openDoc, uploadDoc } from '@/lib/storage';
import { useFetch } from '@/hooks/useFetch';
import { useSuppliers } from '@/hooks/useLookups';
import { useUI } from '@/contexts/UIContext';
import { Badge, Card, StatCard, StatusBadge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, NumberInput, Select, Textarea } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { FilePicker, InfoRow, PageHeader, PeriodFilter, SearchInput, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';

type Dir = 'todas' | 'entrada' | 'saida';
interface FiscalStatus { configured: boolean; provider?: string; environment?: string; message?: string }

async function callFiscal<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('fiscal', { body });
  if (error) {
    let msg = error.message;
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx) msg = (await ctx.json()).error ?? msg;
    } catch { /* corpo não-JSON */ }
    if (msg.includes('Failed to send') || msg.includes('not found') || msg.includes('404')) {
      msg = 'A função de integração fiscal ainda não foi publicada no Supabase (veja o README, seção Notas Fiscais).';
    }
    throw new Error(msg);
  }
  return data as T;
}

export default function NotasPage() {
  const { toast, confirm } = useUI();
  const [dir, setDir] = useState<Dir>('todas');
  const [period, setPeriod] = useState(periodRange('mes'));
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Invoice | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fiscal, setFiscal] = useState<FiscalStatus | null>(null);

  useEffect(() => {
    callFiscal<FiscalStatus>({ action: 'status' }).then(setFiscal).catch((e) => setFiscal({ configured: false, message: e.message }));
  }, []);

  const invoices = useFetch(async () => {
    let q = supabase.from('invoices').select('*, suppliers(name)').or(`issue_date.is.null,and(issue_date.gte.${period.start},issue_date.lte.${period.end})`)
      .order('issue_date', { ascending: false, nullsFirst: true }).order('created_at', { ascending: false });
    if (dir !== 'todas') q = q.eq('direction', dir);
    if (status) q = q.eq('status', status);
    return must(await q) as Invoice[];
  }, [dir, period.start, period.end, status]);

  const rows = useMemo(() => {
    const s = search.toLowerCase();
    return (invoices.data ?? []).filter((i) => !s || (i.number ?? '').includes(s) || (i.access_key ?? '').includes(s)
      || (i.customer_name ?? '').toLowerCase().includes(s) || (i.suppliers?.name ?? '').toLowerCase().includes(s));
  }, [invoices.data, search]);
  const count = (st: string) => (invoices.data ?? []).filter((i) => i.status === st).length;

  async function send(inv: Invoice) {
    const ok = await confirm({
      title: 'Enviar nota para emissão',
      message: `A nota será transmitida ao provedor fiscal${fiscal?.provider ? ` (${fiscal.provider}, ambiente ${fiscal.environment})` : ''}. O status só muda para "Autorizada" com o retorno oficial da SEFAZ/prefeitura.`,
      confirmLabel: 'Enviar',
    });
    if (ok === null) return;
    setBusyId(inv.id);
    try {
      const r = await callFiscal<{ status: string; message?: string }>({ action: 'emitir', invoice_id: inv.id });
      if (r.status === 'autorizada') toast.success('Nota autorizada!');
      else if (r.status === 'rejeitada') toast.error(`Nota rejeitada: ${r.message ?? ''}`);
      else toast.info(`Situação: ${label(INVOICE_STATUS, r.status)}. ${r.message ?? ''}`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusyId(null);
      invoices.reload();
    }
  }

  async function check(inv: Invoice) {
    setBusyId(inv.id);
    try {
      const r = await callFiscal<{ status: string; message?: string }>({ action: 'consultar', invoice_id: inv.id });
      toast.info(`Situação: ${label(INVOICE_STATUS, r.status)}. ${r.message ?? ''}`);
    } catch (e) { toast.error(e); } finally { setBusyId(null); invoices.reload(); }
  }

  async function cancelLocal(inv: Invoice) {
    const r = await confirm({
      title: 'Cancelar registro da nota',
      message: inv.direction === 'saida' ? 'Esta nota ainda não foi autorizada: o registro interno será cancelado.' : 'O registro desta nota de entrada será marcado como cancelado.',
      reason: { label: 'Motivo', required: true }, danger: true, confirmLabel: 'Cancelar registro',
    });
    if (r === null) return;
    const { error } = await supabase.from('invoices').update({ status: 'cancelada', notes: [inv.notes, `Cancelada: ${r}`].filter(Boolean).join('\n') }).eq('id', inv.id);
    if (error) return toast.error(error);
    toast.success('Registro cancelado.');
    invoices.reload();
  }

  return (
    <div>
      <PageHeader title="Notas Fiscais" subtitle="Documentos fiscais de compras e vendas"
        actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Registrar nota</Button>} />

      <div className={`mb-5 flex gap-3 rounded-xl border p-4 text-sm ${fiscal?.configured ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
        {fiscal?.configured ? <ShieldCheck className="h-5 w-5 shrink-0" /> : <ShieldAlert className="h-5 w-5 shrink-0" />}
        <div>
          <p className="font-medium">{fiscal === null ? 'Verificando integração fiscal...' : fiscal.configured
            ? `Integração fiscal ativa: ${fiscal.provider} (ambiente de ${fiscal.environment}).`
            : 'Emissão fiscal não configurada.'}</p>
          {fiscal && !fiscal.configured && (
            <p className="mt-0.5 text-xs">
              {fiscal.message ?? 'Configure um provedor fiscal autorizado com as credenciais da empresa.'} Enquanto isso, as notas podem ser registradas, anexadas e consultadas,
              mas <strong>nenhuma emissão é simulada</strong>: notas de saída ficam como "Apenas cadastrada" ou "Aguardando envio".
            </p>
          )}
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Apenas cadastradas" value={count('cadastrada')} tone="forest" />
        <StatCard label="Aguardando envio" value={count('aguardando_envio') + count('enviada')} tone="amber" />
        <StatCard label="Autorizadas" value={count('autorizada')} tone="green" />
        <StatCard label="Rejeitadas" value={count('rejeitada')} tone="red" />
      </div>

      <Tabs value={dir} onChange={setDir} tabs={[{ value: 'todas', label: 'Todas' }, { value: 'entrada', label: 'Entrada (compras)' }, { value: 'saida', label: 'Saída (vendas)' }]} />

      <Card padded={false}>
        <div className="flex flex-col gap-3 border-b border-gray-100 p-4 xl:flex-row xl:items-center xl:justify-between">
          <PeriodFilter value={period} onChange={setPeriod} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput value={search} onChange={setSearch} placeholder="Número, chave, cliente..." className="sm:w-60" />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Todas as situações" options={INVOICE_STATUS} wrapClassName="sm:w-52" />
          </div>
        </div>
        <DataTable rows={rows} loading={invoices.loading} error={invoices.error} rowKey={(i) => i.id} onRowClick={setDetail} empty="Nenhuma nota no período."
          columns={[
            { key: 'd', header: 'Tipo', render: (i) => <Badge tone={i.direction === 'entrada' ? 'blue' : 'gold'}>{i.direction === 'entrada' ? 'Entrada' : 'Saída'} · {i.model}</Badge> },
            { key: 'n', header: 'Número', render: (i) => <span className="font-mono text-xs">{i.number ? `${i.number}${i.series ? '/' + i.series : ''}` : '—'}</span> },
            { key: 'e', header: 'Emissão', render: (i) => fmtDate(i.issue_date) },
            { key: 'p', header: 'Fornecedor / cliente', render: (i) => <span className="font-medium">{i.direction === 'entrada' ? i.suppliers?.name ?? i.customer_name : i.customer_name ?? 'Consumidor'}</span> },
            { key: 'v', header: 'Valor', align: 'right', render: (i) => brl(i.amount) },
            { key: 's', header: 'Situação', render: (i) => <div><StatusBadge status={i.status} />{i.provider_message && i.status === 'rejeitada' && <p className="mt-0.5 max-w-[200px] truncate text-[10px] text-red-600">{i.provider_message}</p>}</div> },
            {
              key: 'a', header: '', align: 'right',
              render: (i) => (
                <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                  {i.xml_path && <Button size="icon" variant="ghost" title="Abrir XML" onClick={() => openDoc(i.xml_path!).catch(toast.error)}><FileCode className="h-4 w-4" /></Button>}
                  {i.pdf_path && <Button size="icon" variant="ghost" title="Abrir PDF" onClick={() => openDoc(i.pdf_path!).catch(toast.error)}><FileText className="h-4 w-4" /></Button>}
                  {i.direction === 'saida' && ['cadastrada', 'aguardando_envio', 'rejeitada'].includes(i.status) && (
                    <Button size="sm" variant="subtle" icon={<Send className="h-3.5 w-3.5" />} loading={busyId === i.id} disabled={!fiscal?.configured} onClick={() => send(i)}>Emitir</Button>
                  )}
                  {i.status === 'enviada' && <Button size="sm" variant="subtle" icon={<RefreshCw className="h-3.5 w-3.5" />} loading={busyId === i.id} onClick={() => check(i)}>Consultar</Button>}
                  {!['autorizada', 'cancelada', 'enviada'].includes(i.status) && <Button size="icon" variant="ghost" title="Cancelar registro" onClick={() => cancelLocal(i)}><Ban className="h-4 w-4 text-red-500" /></Button>}
                </div>
              ),
            },
          ]} />
      </Card>

      <InvoiceForm open={open} onClose={() => setOpen(false)} onSaved={invoices.reload} />
      <Modal open={!!detail} onClose={() => setDetail(null)} title={`Nota ${detail?.number ?? ''}`} subtitle={detail ? label(INVOICE_STATUS, detail.status) : ''} size="md">
        {detail && (
          <div>
            <InfoRow label="Tipo">{detail.direction === 'entrada' ? 'Entrada (compra)' : 'Saída (venda)'} · {detail.model}</InfoRow>
            <InfoRow label="Número / série">{detail.number ?? '—'} / {detail.series ?? '—'}</InfoRow>
            <InfoRow label="Chave de acesso"><span className="break-all font-mono text-xs">{detail.access_key ?? '—'}</span></InfoRow>
            <InfoRow label="Emissão">{fmtDate(detail.issue_date)}</InfoRow>
            <InfoRow label={detail.direction === 'entrada' ? 'Fornecedor' : 'Cliente'}>{detail.suppliers?.name ?? detail.customer_name ?? '—'}</InfoRow>
            {detail.customer_document && <InfoRow label="CPF/CNPJ">{detail.customer_document}</InfoRow>}
            <InfoRow label="Valor">{brl(detail.amount)}</InfoRow>
            <InfoRow label="Situação"><StatusBadge status={detail.status} /></InfoRow>
            {detail.provider && <InfoRow label="Provedor">{detail.provider}</InfoRow>}
            {detail.authorized_at && <InfoRow label="Autorizada em">{fmtDateTime(detail.authorized_at)}</InfoRow>}
            {detail.provider_message && <p className="mt-3 rounded-lg bg-cream p-3 text-sm">{detail.provider_message}</p>}
            {detail.notes && <p className="mt-3 whitespace-pre-line rounded-lg bg-cream p-3 text-sm text-gray-700">{detail.notes}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}

function InvoiceForm({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUI();
  const suppliers = useSuppliers();
  const [f, setF] = useState({
    direction: 'entrada', model: 'NF-e', number: '', series: '', access_key: '', issue_date: todaySP(), supplier_id: '', customer_name: '',
    customer_document: '', amount: '', status: 'cadastrada', purchase_id: '', sale_id: '', notes: '',
  });
  const [xml, setXml] = useState<File | null>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const purchases = useFetch(async () => must(await supabase.from('purchases').select('id, purchase_number, purchase_date, total, suppliers(name)').eq('status', 'confirmada').order('purchase_date', { ascending: false }).limit(100)) as unknown as Purchase[], [open]);
  const sales = useFetch(async () => must(await supabase.from('sales').select('id, sale_number, sale_date, total, customer_name').neq('status', 'cancelada').order('sale_date', { ascending: false }).limit(100)) as Sale[], [open]);

  useEffect(() => {
    if (!open) return;
    setErr(null); setXml(null); setPdf(null);
    setF({ direction: 'entrada', model: 'NF-e', number: '', series: '', access_key: '', issue_date: todaySP(), supplier_id: '', customer_name: '', customer_document: '', amount: '', status: 'cadastrada', purchase_id: '', sale_id: '', notes: '' });
  }, [open]);

  async function onXml(file: File | null) {
    setXml(file);
    if (!file || f.direction !== 'entrada') return;
    try {
      const d = parseNfeXml(await file.text());
      const sup = (suppliers.data ?? []).find((s) => s.document && s.document === d.supplierDocument);
      setF((x) => ({ ...x, number: d.number ?? x.number, series: d.series ?? x.series, access_key: d.accessKey ?? x.access_key, issue_date: d.issueDate ?? x.issue_date,
        amount: toInput(d.total, 2), supplier_id: sup?.id ?? x.supplier_id, customer_name: sup ? '' : d.supplierName ?? '' }));
      toast.success('Dados lidos do XML.');
    } catch (e) { toast.error(e instanceof Error ? e.message : e); }
  }

  async function save() {
    const amount = f.amount === '' ? 0 : parseNum(f.amount);
    if (Number.isNaN(amount) || amount < 0) return setErr('Valor inválido.');
    if (f.access_key && f.access_key.length !== 44) return setErr('A chave de acesso deve ter 44 dígitos.');
    if (f.direction === 'entrada' && !f.supplier_id && !f.customer_name.trim()) return setErr('Informe o fornecedor.');
    if (f.direction === 'saida' && !f.sale_id && f.status === 'aguardando_envio') return setErr('Para enviar à emissão, vincule a nota a uma venda.');
    setBusy(true);
    try {
      const xml_path = xml ? await uploadDoc('notas', xml) : null;
      const pdf_path = pdf ? await uploadDoc('notas', pdf) : null;
      const { error } = await supabase.from('invoices').insert({
        direction: f.direction, model: f.model, number: f.number.trim() || null, series: f.series.trim() || null, access_key: f.access_key || null,
        issue_date: f.issue_date || null, supplier_id: f.direction === 'entrada' ? f.supplier_id || null : null, customer_name: f.customer_name.trim() || null,
        customer_document: f.customer_document.replace(/\D/g, '') || null, amount, status: f.status, purchase_id: f.purchase_id || null,
        sale_id: f.sale_id || null, notes: f.notes.trim() || null, xml_path, pdf_path,
      });
      if (error) throw error;
      toast.success('Nota registrada.');
      onSaved();
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }

  const isOut = f.direction === 'saida';
  return (
    <Modal open={open} onClose={onClose} title="Registrar nota fiscal" size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Tipo *" value={f.direction} onChange={(e) => setF({ ...f, direction: e.target.value, status: 'cadastrada', model: e.target.value === 'saida' ? 'NFC-e' : 'NF-e' })}
          options={[{ value: 'entrada', label: 'Entrada (nota de compra)' }, { value: 'saida', label: 'Saída (nota de venda)' }]} />
        <Select label="Modelo" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} options={['NF-e', 'NFC-e', 'NFS-e', 'outro'].map((v) => ({ value: v, label: v }))} />
        {!isOut && <div className="sm:col-span-2"><FilePicker label="XML da nota (preenche os campos automaticamente)" accept=".xml" file={xml} onFile={onXml} /></div>}
        <Input label="Número" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} />
        <Input label="Série" value={f.series} onChange={(e) => setF({ ...f, series: e.target.value })} />
        <Input label="Chave de acesso" value={f.access_key} onChange={(e) => setF({ ...f, access_key: e.target.value.replace(/\D/g, '').slice(0, 44) })} wrapClassName="sm:col-span-2" />
        <Input label="Data de emissão" type="date" value={f.issue_date} onChange={(e) => setF({ ...f, issue_date: e.target.value })} />
        <NumberInput label="Valor (R$)" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        {isOut ? (
          <>
            <Input label="Cliente" value={f.customer_name} onChange={(e) => setF({ ...f, customer_name: e.target.value })} placeholder="Consumidor final" />
            <Input label="CPF/CNPJ do cliente" value={f.customer_document} onChange={(e) => setF({ ...f, customer_document: e.target.value })} />
            <Select label="Venda vinculada" value={f.sale_id} placeholder="Nenhuma" wrapClassName="sm:col-span-2"
              onChange={(e) => { const s = sales.data?.find((x) => x.id === e.target.value); setF({ ...f, sale_id: e.target.value, amount: s ? toInput(s.total, 2) : f.amount, customer_name: s?.customer_name ?? f.customer_name }); }}
              options={(sales.data ?? []).map((s) => ({ value: s.id, label: `Venda nº ${s.sale_number} · ${fmtDateTime(s.sale_date)} · ${brl(s.total)}${s.customer_name ? ' · ' + s.customer_name : ''}` }))} />
            <Select label="Situação inicial" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} wrapClassName="sm:col-span-2"
              options={[{ value: 'cadastrada', label: 'Apenas cadastrada' }, { value: 'aguardando_envio', label: 'Aguardando envio ao provedor' }]}
              hint="Status 'Autorizada' ou 'Rejeitada' só podem vir do provedor fiscal." />
          </>
        ) : (
          <>
            <Select label="Fornecedor" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })} placeholder="Selecione..."
              options={(suppliers.data ?? []).map((s) => ({ value: s.id, label: s.name }))} hint={!f.supplier_id && f.customer_name ? `Do XML: ${f.customer_name}` : undefined} />
            <Select label="Compra vinculada" value={f.purchase_id} onChange={(e) => setF({ ...f, purchase_id: e.target.value })} placeholder="Nenhuma"
              options={(purchases.data ?? []).map((p) => ({ value: p.id, label: `Compra #${p.purchase_number} · ${fmtDate(p.purchase_date)} · ${brl(p.total)}` }))} />
          </>
        )}
        <div className="sm:col-span-2"><FilePicker label="PDF (DANFE) ou imagem" accept=".pdf,image/*" file={pdf} onFile={setPdf} /></div>
        {isOut && <div className="sm:col-span-2"><FilePicker label="XML" accept=".xml" file={xml} onFile={setXml} /></div>}
        <Textarea label="Observações" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} wrapClassName="sm:col-span-2" />
      </div>
      {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      <p className="mt-3 flex gap-2 text-xs text-gray-500"><Info className="h-4 w-4 shrink-0" />Compras confirmadas com número/chave de nota já geram o registro de entrada automaticamente.</p>
    </Modal>
  );
}
