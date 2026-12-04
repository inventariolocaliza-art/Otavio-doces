import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, FileUp, CheckCircle2, Save, Ban, PackagePlus, Paperclip, Building2 } from 'lucide-react';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Purchase, PurchaseItem, Supplier, Product } from '@/lib/types';
import { PAYMENT_METHODS, label } from '@/lib/constants';
import { brl, fmtDate, fmtDateTime, num, parseNum, round2, todaySP, toInput } from '@/lib/format';
import { parseNfeXml, mapUnit, type NfeData } from '@/lib/nfe';
import { uploadDoc, openDoc } from '@/lib/storage';
import { useProducts, useSuppliers, useProductOptions } from '@/hooks/useLookups';
import { useUI } from '@/contexts/UIContext';
import { Card, StatusBadge, Badge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, NumberInput, Select, Textarea } from '@/components/ui/Field';
import { Combobox, FilePicker, InfoRow, PageHeader, Spinner } from '@/components/ui/Misc';
import { SupplierForm } from './ComprasPage';

interface Row { key: string; product_id: string; quantity: string; unit_cost: string; xml?: { description: string; unit: string; ncm: string | null; total: number } }

const newRow = (): Row => ({ key: crypto.randomUUID(), product_id: '', quantity: '', unit_cost: '' });
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

export default function PurchaseEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { toast, confirm, withStock } = useUI();
  const isNew = id === 'nova';
  const products = useProducts();
  const suppliers = useSuppliers();
  const productOptions = useProductOptions(products.data);
  const xmlRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(!isNew);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [h, setH] = useState({
    supplier_id: '', purchase_date: todaySP(), invoice_number: '', invoice_key: '', payment_method: 'pix', due_date: '',
    is_paid: true, paid_at: todaySP(), freight: '', discount: '', notes: '',
  });
  const [rows, setRows] = useState<Row[]>([newRow()]);
  const [file, setFile] = useState<File | null>(null);
  const [xmlSupplier, setXmlSupplier] = useState<NfeData | null>(null);
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const editable = isNew || purchase?.status === 'rascunho';

  async function load() {
    if (isNew) return;
    setLoading(true);
    try {
      const p = must(await supabase.from('purchases').select('*, suppliers(name)').eq('id', id!).single()) as Purchase;
      const it = must(await supabase.from('purchase_items').select('*, products(name, unit)').eq('purchase_id', id!)) as PurchaseItem[];
      setPurchase(p);
      setItems(it);
      setH({
        supplier_id: p.supplier_id ?? '', purchase_date: p.purchase_date, invoice_number: p.invoice_number ?? '', invoice_key: p.invoice_key ?? '',
        payment_method: p.payment_method, due_date: p.due_date ?? '', is_paid: p.is_paid, paid_at: p.paid_at ?? p.purchase_date,
        freight: toInput(p.freight, 2), discount: toInput(p.discount, 2), notes: p.notes ?? '',
      });
      setRows(it.length ? it.map((i) => ({ key: i.id, product_id: i.product_id, quantity: toInput(i.quantity), unit_cost: toInput(i.unit_cost, 4) })) : [newRow()]);
    } catch (e) {
      toast.error(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (isNew && params.get('xml') === '1') setTimeout(() => xmlRef.current?.click(), 300);
  }, [isNew, params]);

  const itemsTotal = useMemo(() => rows.reduce((s, r) => {
    const q = parseNum(r.quantity); const c = parseNum(r.unit_cost);
    return s + (Number.isNaN(q) || Number.isNaN(c) ? 0 : round2(q * c));
  }, 0), [rows]);
  const freight = parseNum(h.freight) || 0;
  const discount = parseNum(h.discount) || 0;
  const total = round2(itemsTotal + freight - discount);

  const setRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  // ---------- Importação de XML ----------
  async function importXml(f: File) {
    try {
      const data = parseNfeXml(await f.text());
      if (data.accessKey) {
        const { data: dup } = await supabase.from('purchases').select('purchase_number, status').eq('invoice_key', data.accessKey).neq('status', 'cancelada').maybeSingle();
        if (dup) toast.warning(`Atenção: esta NF-e já foi lançada na compra #${dup.purchase_number}. O sistema impedirá a duplicidade.`);
      }
      const doc = data.supplierDocument;
      const sup = (suppliers.data ?? []).find((s) => doc && s.document === doc);
      setXmlSupplier(sup ? null : data);
      const prods = products.data ?? [];
      setH((s) => ({
        ...s,
        supplier_id: sup?.id ?? '',
        purchase_date: data.issueDate ?? s.purchase_date,
        invoice_number: data.number ?? '',
        invoice_key: data.accessKey ?? '',
        freight: toInput(data.freight, 2),
        discount: toInput(data.discount, 2),
        due_date: data.dueDates[0] ?? s.due_date,
        is_paid: data.dueDates.length === 0 ? s.is_paid : false,
      }));
      setRows(data.items.map((it) => {
        const match = prods.find((p) => norm(p.name) === norm(it.description));
        return {
          key: crypto.randomUUID(), product_id: match?.id ?? '', quantity: toInput(it.quantity), unit_cost: toInput(it.unitPrice, 4),
          xml: { description: it.description, unit: it.unit, ncm: it.ncm, total: it.total },
        };
      }));
      setFile(f);
      toast.success(`NF-e nº ${data.number ?? ''} lida: ${data.items.length} item(ns). Confira os produtos vinculados.`);
      if (Math.abs(data.items.reduce((s, i) => s + i.total, 0) + data.freight - data.discount - data.total) > 0.05) {
        toast.warning('O total da nota possui impostos/encargos adicionais. Confira o valor total antes de confirmar.');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : e);
    }
  }

  async function createProductFromXml(r: Row) {
    if (!r.xml) return;
    const { data, error } = await supabase.from('products').insert({
      name: r.xml.description.slice(0, 120), kind: 'ingrediente', unit: mapUnit(r.xml.unit), ncm: r.xml.ncm && /^\d{8}$/.test(r.xml.ncm) ? r.xml.ncm : null,
      supplier_id: h.supplier_id || null,
    }).select().single();
    if (error) return toast.error(error);
    await products.reload();
    setRow(r.key, { product_id: (data as Product).id });
    toast.success(`Produto "${(data as Product).name}" cadastrado como ingrediente (ajuste o tipo no Estoque se necessário).`);
  }

  // ---------- Salvar ----------
  function validate(): { product_id: string; quantity: number; unit_cost: number }[] | null {
    const e: string[] = [];
    if (!h.purchase_date) e.push('Informe a data da compra.');
    if (!h.supplier_id) e.push('Selecione o fornecedor.');
    if (!h.is_paid && !h.due_date) e.push('Informe o vencimento (compra a pagar).');
    if (Number.isNaN(parseNum(h.freight || '0')) || freight < 0) e.push('Frete inválido.');
    if (Number.isNaN(parseNum(h.discount || '0')) || discount < 0) e.push('Desconto inválido.');
    const valid = rows.filter((r) => r.product_id || r.quantity || r.unit_cost);
    if (valid.length === 0) e.push('Adicione ao menos um item.');
    const out = valid.map((r, i) => {
      const q = parseNum(r.quantity); const c = parseNum(r.unit_cost);
      if (!r.product_id) e.push(`Item ${i + 1}: selecione o produto.`);
      if (Number.isNaN(q) || q <= 0) e.push(`Item ${i + 1}: quantidade inválida.`);
      if (Number.isNaN(c) || c < 0) e.push(`Item ${i + 1}: valor unitário inválido.`);
      return { product_id: r.product_id, quantity: q, unit_cost: c };
    });
    if (total <= 0 && valid.length) e.push('O total da compra deve ser maior que zero.');
    setErrors(e);
    return e.length ? null : out;
  }

  async function saveDraft(silent = false): Promise<string | null> {
    const its = validate();
    if (!its) return null;
    setBusy(true);
    try {
      let attachment_path = purchase?.attachment_path ?? null;
      if (file) attachment_path = await uploadDoc('compras', file);
      const payload = {
        supplier_id: h.supplier_id || null, purchase_date: h.purchase_date, invoice_number: h.invoice_number.trim() || null,
        invoice_key: h.invoice_key.replace(/\D/g, '') || null, payment_method: h.payment_method, due_date: h.is_paid ? null : h.due_date || null,
        is_paid: h.is_paid, paid_at: h.is_paid ? h.paid_at || h.purchase_date : null, freight, discount,
        items_total: itemsTotal, total, notes: h.notes.trim() || null, attachment_path,
      };
      let pid = purchase?.id;
      if (!pid) {
        const p = must(await supabase.from('purchases').insert(payload).select().single()) as Purchase;
        pid = p.id;
      } else {
        must(await supabase.from('purchases').update(payload).eq('id', pid).select().single());
        must(await supabase.from('purchase_items').delete().eq('purchase_id', pid).select());
      }
      must(await supabase.from('purchase_items').insert(its.map((i) => ({ ...i, purchase_id: pid }))).select());
      setFile(null);
      if (!silent) toast.success('Rascunho salvo.');
      if (isNew) nav(`/compras/${pid}`, { replace: true });
      return pid!;
    } catch (e) {
      toast.error(e);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function confirmPurchase() {
    if (!validate()) return;
    const ok = await confirm({
      title: 'Confirmar compra',
      message: (
        <div className="space-y-2">
          <p>Ao confirmar, o sistema irá:</p>
          <ul className="list-disc pl-5 text-sm">
            <li>dar entrada de {rows.filter((r) => r.product_id).length} item(ns) no estoque e recalcular o custo médio;</li>
            <li>lançar <strong>{brl(total)}</strong> em despesas no financeiro ({h.is_paid ? 'já pago' : `a pagar em ${fmtDate(h.due_date)}`}).</li>
          </ul>
          <p className="text-xs text-gray-500">Após confirmada, a compra só pode ser corrigida por cancelamento.</p>
        </div>
      ),
      confirmLabel: 'Confirmar compra',
    });
    if (ok === null) return;
    const pid = await saveDraft(true);
    if (!pid) return;
    setBusy(true);
    try {
      await rpc('purchase_confirm', { p_id: pid });
      toast.success('Compra confirmada! Estoque e financeiro atualizados.');
      if (isNew) nav(`/compras/${pid}`, { replace: true });
      else await load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  async function cancelPurchase() {
    const reason = await confirm({
      title: 'Cancelar compra',
      message: 'O estoque dos itens será estornado e a despesa no financeiro será cancelada. Esta ação não pode ser desfeita.',
      reason: { label: 'Motivo do cancelamento', required: true },
      confirmLabel: 'Cancelar compra',
      danger: true,
    });
    if (reason === null) return;
    setBusy(true);
    try {
      const r = await withStock((allow) => rpc('purchase_cancel', { p_id: purchase!.id, p_reason: reason, p_allow_negative: allow }));
      if (r !== undefined) {
        toast.success('Compra cancelada.');
        await load();
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  async function deleteDraft() {
    const ok = await confirm({ title: 'Excluir rascunho', message: 'O rascunho será excluído definitivamente (não afetou estoque nem financeiro).', danger: true, confirmLabel: 'Excluir' });
    if (ok === null) return;
    const { error } = await supabase.from('purchases').delete().eq('id', purchase!.id);
    if (error) return toast.error(error);
    toast.success('Rascunho excluído.');
    nav('/compras');
  }

  async function saveNotesAttachment() {
    setBusy(true);
    try {
      const patch: Record<string, unknown> = { notes: h.notes.trim() || null };
      if (file) patch.attachment_path = await uploadDoc('compras', file);
      must(await supabase.from('purchases').update(patch).eq('id', purchase!.id).select().single());
      setFile(null);
      toast.success('Informações atualizadas.');
      load();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (!isNew && !purchase) return <p className="text-sm text-gray-500">Compra não encontrada.</p>;

  return (
    <div>
      <button onClick={() => nav('/compras')} className="mb-3 inline-flex items-center gap-1 text-sm text-forest hover:underline">
        <ArrowLeft className="h-4 w-4" /> Voltar para compras
      </button>
      <PageHeader
        title={isNew ? 'Nova compra' : `Compra #${purchase!.purchase_number}`}
        subtitle={purchase ? <span className="flex items-center gap-2"><StatusBadge status={purchase.status} /> criada em {fmtDateTime(purchase.created_at)}</span> : 'Preencha manualmente ou importe o XML da NF-e'}
        actions={
          editable ? (
            <>
              <Button variant="outline" icon={<FileUp className="h-4 w-4" />} onClick={() => xmlRef.current?.click()}>Importar XML</Button>
              {purchase && <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={deleteDraft}>Excluir</Button>}
              <Button variant="secondary" icon={<Save className="h-4 w-4" />} loading={busy} onClick={() => saveDraft()}>Salvar rascunho</Button>
              <Button icon={<CheckCircle2 className="h-4 w-4" />} loading={busy} onClick={confirmPurchase}>Confirmar compra</Button>
            </>
          ) : purchase?.status === 'confirmada' ? (
            <Button variant="danger" icon={<Ban className="h-4 w-4" />} loading={busy} onClick={cancelPurchase}>Cancelar compra</Button>
          ) : null
        }
      />
      <input ref={xmlRef} type="file" accept=".xml,text/xml,application/xml" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) importXml(f); e.target.value = ''; }} />

      {purchase?.status === 'cancelada' && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">Compra cancelada. Motivo: {purchase.cancel_reason}</div>
      )}
      {errors.length > 0 && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}

      {xmlSupplier && editable && (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-gold-300 bg-gold-50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <Building2 className="mt-0.5 h-5 w-5 text-gold-700" />
            <div>
              <p className="font-medium text-forest">Fornecedor da nota não cadastrado</p>
              <p className="text-gray-700">{xmlSupplier.supplierName} · CNPJ {xmlSupplier.supplierDocument}</p>
            </div>
          </div>
          <Button size="sm" onClick={async () => {
            const { data, error } = await supabase.from('suppliers').insert({
              name: xmlSupplier.supplierName ?? 'Fornecedor', trade_name: xmlSupplier.supplierTradeName, document: xmlSupplier.supplierDocument,
              phone: xmlSupplier.supplierPhone, address: xmlSupplier.supplierAddress,
            }).select().single();
            if (error) return toast.error(error);
            await suppliers.reload();
            setH((s) => ({ ...s, supplier_id: (data as Supplier).id }));
            setXmlSupplier(null);
            toast.success('Fornecedor cadastrado a partir da NF-e.');
          }}>Cadastrar fornecedor</Button>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <Card title="Dados da compra">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-1">
                <Select label="Fornecedor *" value={h.supplier_id} disabled={!editable} onChange={(e) => setH({ ...h, supplier_id: e.target.value })}
                  placeholder="Selecione..." options={(suppliers.data ?? []).filter((s) => s.active || s.id === h.supplier_id).map((s) => ({ value: s.id, label: s.name }))} wrapClassName="flex-1" />
                {editable && <Button variant="outline" size="icon" title="Novo fornecedor" onClick={() => setSupplierFormOpen(true)}><Plus className="h-4 w-4" /></Button>}
              </div>
              <Input label="Data da compra *" type="date" value={h.purchase_date} disabled={!editable} onChange={(e) => setH({ ...h, purchase_date: e.target.value })} />
              <Input label="Nº da nota fiscal" value={h.invoice_number} disabled={!editable} onChange={(e) => setH({ ...h, invoice_number: e.target.value })} />
              <Input label="Chave de acesso (44 dígitos)" value={h.invoice_key} disabled={!editable} onChange={(e) => setH({ ...h, invoice_key: e.target.value.replace(/\D/g, '').slice(0, 44) })} wrapClassName="sm:col-span-2 lg:col-span-3" />
              <Select label="Forma de pagamento *" value={h.payment_method} disabled={!editable} onChange={(e) => setH({ ...h, payment_method: e.target.value })} options={PAYMENT_METHODS} />
              <div className="flex items-end pb-2">
                <Checkbox label="Já está pago" checked={h.is_paid} disabled={!editable} onChange={(v) => setH({ ...h, is_paid: v })} />
              </div>
              {h.is_paid ? (
                <Input label="Data do pagamento" type="date" value={h.paid_at} disabled={!editable} onChange={(e) => setH({ ...h, paid_at: e.target.value })} />
              ) : (
                <Input label="Vencimento *" type="date" value={h.due_date} disabled={!editable} onChange={(e) => setH({ ...h, due_date: e.target.value })} />
              )}
            </div>
          </Card>

          <Card title="Produtos adquiridos" padded={false}
            actions={editable && <Button size="sm" variant="subtle" icon={<Plus className="h-4 w-4" />} onClick={() => setRows([...rows, newRow()])}>Adicionar item</Button>}>
            {editable ? (
              <div className="divide-y divide-gray-100">
                {rows.map((r, idx) => {
                  const p = products.data?.find((x) => x.id === r.product_id);
                  const q = parseNum(r.quantity); const c = parseNum(r.unit_cost);
                  return (
                    <div key={r.key} className="grid gap-3 p-4 md:grid-cols-[1fr_120px_140px_110px_40px] md:items-end">
                      <div>
                        {r.xml && (
                          <p className="mb-1 flex flex-wrap items-center gap-1 text-xs text-gray-500">
                            <Badge tone="blue">NF-e</Badge> {r.xml.description} · {num(r.xml.total ? r.xml.total : 0, 2)} R$ · {r.xml.unit}
                            {!r.product_id && (
                              <button className="ml-1 inline-flex items-center gap-1 font-medium text-forest hover:underline" onClick={() => createProductFromXml(r)}>
                                <PackagePlus className="h-3.5 w-3.5" /> cadastrar produto
                              </button>
                            )}
                          </p>
                        )}
                        <Combobox label={`Item ${idx + 1}`} value={r.product_id} onChange={(v) => setRow(r.key, { product_id: v, unit_cost: r.unit_cost || toInput(products.data?.find((x) => x.id === v)?.avg_cost, 4) })} options={productOptions} placeholder="Selecione o produto" />
                      </div>
                      <NumberInput label="Quantidade" value={r.quantity} onChange={(e) => setRow(r.key, { quantity: e.target.value })} suffix={p?.unit} />
                      <NumberInput label="Valor unitário (R$)" value={r.unit_cost} onChange={(e) => setRow(r.key, { unit_cost: e.target.value })} />
                      <div className="text-right text-sm md:pb-2.5">
                        <span className="text-xs text-gray-500 md:hidden">Total: </span>
                        <span className="tabular-nums font-semibold">{brl(Number.isNaN(q) || Number.isNaN(c) ? 0 : q * c)}</span>
                      </div>
                      <Button size="icon" variant="ghost" title="Remover item" onClick={() => setRows(rows.length > 1 ? rows.filter((x) => x.key !== r.key) : [newRow()])}>
                        <Trash2 className="h-4 w-4 text-red-500" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="bg-white/40 text-left text-[11px] uppercase tracking-wide text-forest-400">
                    <th className="px-4 py-2">Produto</th><th className="px-4 py-2 text-right">Qtd.</th><th className="px-4 py-2 text-right">Unitário</th><th className="px-4 py-2 text-right">Total</th>
                  </tr></thead>
                  <tbody className="divide-y divide-gray-50">
                    {items.map((i) => (
                      <tr key={i.id}>
                        <td className="px-4 py-2.5 font-medium">{i.products?.name}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{num(i.quantity)} {i.products?.unit}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{brl(i.unit_cost)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-medium">{brl(i.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Resumo">
            <InfoRow label="Itens">{brl(itemsTotal)}</InfoRow>
            {editable ? (
              <div className="my-2 grid grid-cols-2 gap-3">
                <NumberInput label="Frete (R$)" value={h.freight} onChange={(e) => setH({ ...h, freight: e.target.value })} />
                <NumberInput label="Desconto (R$)" value={h.discount} onChange={(e) => setH({ ...h, discount: e.target.value })} />
              </div>
            ) : (
              <>
                <InfoRow label="Frete">{brl(purchase?.freight)}</InfoRow>
                <InfoRow label="Desconto">− {brl(purchase?.discount)}</InfoRow>
              </>
            )}
            <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-3">
              <span className="font-medium text-forest">Total</span>
              <span className="font-serif text-2xl font-semibold text-forest tabular-nums">{brl(editable ? total : purchase?.total)}</span>
            </div>
            {freight > 0 || discount > 0 ? <p className="mt-2 text-xs text-gray-500">Frete e desconto são rateados no custo de cada item.</p> : null}
            {purchase && purchase.status !== 'rascunho' && (
              <div className="mt-3 border-t border-gray-100 pt-3">
                <InfoRow label="Pagamento">{label(PAYMENT_METHODS, purchase.payment_method)}</InfoRow>
                <InfoRow label="Situação">{purchase.is_paid ? `Pago em ${fmtDate(purchase.paid_at)}` : `A pagar até ${fmtDate(purchase.due_date ?? purchase.purchase_date)}`}</InfoRow>
              </div>
            )}
          </Card>
          <Card title="Nota fiscal / comprovante">
            <div className="space-y-3">
              {purchase?.attachment_path && (
                <Button variant="outline" size="sm" icon={<Paperclip className="h-4 w-4" />} onClick={() => openDoc(purchase.attachment_path!).catch(toast.error)}>
                  Abrir anexo atual
                </Button>
              )}
              {purchase?.status !== 'cancelada' && (
                <FilePicker label="Anexar arquivo (PDF, imagem ou XML)" accept=".pdf,.xml,image/*" file={file} onFile={setFile} existing={purchase?.attachment_path} hint="Máximo 10 MB. Armazenado de forma privada." />
              )}
              <Textarea label="Observações" value={h.notes} onChange={(e) => setH({ ...h, notes: e.target.value })} rows={3} disabled={purchase?.status === 'cancelada'} />
              {purchase?.status === 'confirmada' && (
                <Button size="sm" variant="secondary" loading={busy} onClick={saveNotesAttachment}>Salvar observações e anexo</Button>
              )}
            </div>
          </Card>
        </div>
      </div>
      <SupplierForm open={supplierFormOpen} onClose={() => setSupplierFormOpen(false)} supplier={null}
        onSaved={async (s) => { await suppliers.reload(); setH((x) => ({ ...x, supplier_id: s.id })); }} />
    </div>
  );
}
