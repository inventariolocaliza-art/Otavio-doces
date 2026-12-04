import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Ban, Undo2, Package } from 'lucide-react';
import { productPhotoUrl } from '@/lib/productPhotos';
import { ProductThumb } from '@/components/ui/ProductThumb';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Product, Sale, SaleItem } from '@/lib/types';
import { PAYMENT_METHODS, SALE_ORIGINS, label } from '@/lib/constants';
import { addDays, brl, fmtDate, fmtDateTime, nowSPInput, num, parseNum, round2, spInputToISO, todaySP, toInput } from '@/lib/format';
import { useUI } from '@/contexts/UIContext';
import { useProductOptions } from '@/hooks/useLookups';
import { useFetch } from '@/hooks/useFetch';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, NumberInput, Select, Textarea } from '@/components/ui/Field';
import { Combobox, InfoRow } from '@/components/ui/Misc';
import { Badge, StatusBadge } from '@/components/ui/Card';

interface Row { key: string; product_id: string; quantity: string; unit_price: string; discount: string }
const newRow = (): Row => ({ key: crypto.randomUUID(), product_id: '', quantity: '1', unit_price: '', discount: '' });

export function NewSaleModal({ open, onClose, onSaved, products }: {
  open: boolean; onClose: () => void; onSaved: () => void; products: Product[];
}) {
  const { toast, withStock } = useUI();
  const [origin, setOrigin] = useState('loja');
  const [date, setDate] = useState(nowSPInput());
  const [customer, setCustomer] = useState('');
  const [phone, setPhone] = useState('');
  const [delivery, setDelivery] = useState('');
  const [payment, setPayment] = useState('pix');
  const [isPaid, setIsPaid] = useState(true);
  const [dueDate, setDueDate] = useState('');
  const [discount, setDiscount] = useState('');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<Row[]>([newRow()]);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [allKinds, setAllKinds] = useState(false);

  const kinds: Product['kind'][] | undefined = allKinds ? undefined : ['produto_acabado', 'mercadoria'];
  const options = useProductOptions(products, kinds, true);

  useEffect(() => {
    if (!open) return;
    setOrigin('loja'); setDate(nowSPInput()); setCustomer(''); setPhone(''); setDelivery(''); setPayment('pix');
    setIsPaid(true); setDueDate(''); setDiscount(''); setNotes(''); setRows([newRow()]); setErrors([]);
  }, [open]);

  const setRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  // Vitrine: produtos à venda (acabados e mercadorias), com foto primeiro
  const showcase = useMemo(
    () => products.filter((p) => p.active && (p.kind === 'produto_acabado' || p.kind === 'mercadoria'))
      .sort((a, b) => Number(!!b.image_path) - Number(!!a.image_path) || a.name.localeCompare(b.name)),
    [products],
  );
  /** Toque na vitrine: soma 1 se já está na venda; senão usa a linha vazia ou cria uma nova. */
  const addProduct = (pr: Product) => setRows((rs) => {
    const existing = rs.find((r) => r.product_id === pr.id);
    if (existing) {
      const q = parseNum(existing.quantity);
      return rs.map((r) => (r.key === existing.key ? { ...r, quantity: toInput((Number.isNaN(q) ? 0 : q) + 1) } : r));
    }
    const filled = { product_id: pr.id, quantity: '1', unit_price: toInput(pr.sale_price ?? null, 2) };
    const empty = rs.find((r) => !r.product_id);
    return empty ? rs.map((r) => (r.key === empty.key ? { ...r, ...filled } : r)) : [...rs, { ...newRow(), ...filled }];
  });

  const lineTotal = (r: Row) => {
    const q = parseNum(r.quantity); const p = parseNum(r.unit_price); const d = parseNum(r.discount || '0');
    if ([q, p, d].some(Number.isNaN)) return 0;
    return round2(q * p - d);
  };
  const subtotal = useMemo(() => rows.reduce((s, r) => s + lineTotal(r), 0), [rows]);
  const disc = parseNum(discount || '0') || 0;
  const total = round2(subtotal - disc);

  async function submit() {
    const e: string[] = [];
    const items = rows.filter((r) => r.product_id || r.unit_price);
    if (!items.length) e.push('Adicione ao menos um produto.');
    items.forEach((r, i) => {
      const q = parseNum(r.quantity); const p = parseNum(r.unit_price); const d = parseNum(r.discount || '0');
      if (!r.product_id) e.push(`Item ${i + 1}: selecione o produto.`);
      if (Number.isNaN(q) || q <= 0) e.push(`Item ${i + 1}: quantidade inválida.`);
      if (Number.isNaN(p) || p < 0) e.push(`Item ${i + 1}: preço inválido.`);
      if (Number.isNaN(d) || d < 0 || lineTotal(r) < 0) e.push(`Item ${i + 1}: desconto inválido.`);
    });
    if (Number.isNaN(parseNum(discount || '0')) || disc < 0) e.push('Desconto da venda inválido.');
    if (total < 0) e.push('O desconto é maior que o subtotal.');
    if (origin === 'encomenda' && !customer.trim()) e.push('Informe o nome do cliente da encomenda.');
    if (!isPaid && !dueDate) e.push('Informe a data prevista de recebimento.');
    setErrors(e);
    if (e.length) return;

    setBusy(true);
    try {
      const res = await withStock((allow) =>
        rpc<string>('sale_create', {
          p: {
            sale_date: spInputToISO(date), origin, customer_name: customer.trim(), customer_phone: phone.trim(),
            delivery_date: origin === 'encomenda' ? delivery : '', payment_method: payment, discount: disc, is_paid: isPaid,
            due_date: isPaid ? '' : dueDate, notes: notes.trim(),
            items: items.map((r) => ({ product_id: r.product_id, quantity: parseNum(r.quantity), unit_price: parseNum(r.unit_price), discount: parseNum(r.discount || '0') })),
          },
          p_allow_negative: allow,
        }),
      );
      if (res === undefined) return;
      toast.success(`Venda registrada: ${brl(total)}.`);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Nova venda" subtitle="Doceria, encomendas e delivery (vendas de feira ficam no módulo Feiras)" size="xl"
      footer={
        <div className="flex w-full flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-gray-600">Total: <strong className="font-serif text-xl text-forest">{brl(total)}</strong></span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button onClick={submit} loading={busy}>Registrar venda</Button>
          </div>
        </div>
      }>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select label="Origem *" value={origin} onChange={(e) => setOrigin(e.target.value)} options={SALE_ORIGINS.filter((o) => o.value !== 'feira')} />
          <Input label="Data e horário *" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
          <Input label={origin === 'encomenda' ? 'Cliente *' : 'Cliente'} value={customer} onChange={(e) => setCustomer(e.target.value)} />
          <Input label="Telefone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          {origin === 'encomenda' && <Input label="Data de entrega" type="date" value={delivery} onChange={(e) => setDelivery(e.target.value)} />}
        </div>

        <div className="rounded-xl border border-gray-200">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2.5">
            <span className="text-sm font-medium text-forest">Produtos</span>
            <div className="flex items-center gap-3">
              <Checkbox label={<span className="text-xs">Mostrar todos os tipos</span>} checked={allKinds} onChange={setAllKinds} />
              <Button size="sm" variant="subtle" icon={<Plus className="h-4 w-4" />} onClick={() => setRows([...rows, newRow()])}>Item</Button>
            </div>
          </div>
          {/* Vitrine: toque para adicionar */}
          {showcase.length > 0 && (
            <div className="border-b border-gray-100 bg-cream/50 px-4 py-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-forest/50">Toque para adicionar</p>
              <div className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-1">
                {showcase.map((pr) => {
                  const inCart = rows.filter((r) => r.product_id === pr.id).reduce((s, r) => s + (parseNum(r.quantity) || 0), 0);
                  const url = productPhotoUrl(pr.image_path);
                  return (
                    <button key={pr.id} type="button" onClick={() => addProduct(pr)} title={pr.name}
                      className={`group relative w-[104px] shrink-0 overflow-hidden rounded-2xl border bg-white text-left transition hover:-translate-y-0.5 hover:shadow-md ${inCart ? 'border-forest ring-2 ring-forest/20' : 'border-gray-200'}`}>
                      <span className="block aspect-square w-full overflow-hidden bg-gradient-to-br from-cream to-gold-100">
                        {url ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                          : <span className="flex h-full items-center justify-center text-gold-600"><Package className="h-8 w-8" strokeWidth={1.3} /></span>}
                      </span>
                      <span className="block px-2 pb-2 pt-1.5">
                        <span className="block truncate text-xs font-semibold text-forest">{pr.name}</span>
                        <span className="block text-[11px] tabular-nums text-gray-500">{pr.sale_price ? brl(pr.sale_price) : 'sem preço'}</span>
                      </span>
                      {inCart > 0 && (
                        <span className="absolute right-1.5 top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-forest px-1.5 text-[11px] font-bold text-gold shadow">{num(inCart)}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="divide-y divide-gray-100">
            {rows.map((r, i) => {
              const p = products.find((x) => x.id === r.product_id);
              return (
                <div key={r.key} className="grid gap-3 p-4 md:grid-cols-[1fr_100px_120px_110px_100px_40px] md:items-end">
                  <Combobox label={`Item ${i + 1}`} value={r.product_id} options={options}
                    onChange={(v) => { const pr = products.find((x) => x.id === v); setRow(r.key, { product_id: v, unit_price: toInput(pr?.sale_price ?? null, 2) }); }} />
                  <NumberInput label="Qtd." value={r.quantity} onChange={(e) => setRow(r.key, { quantity: e.target.value })} suffix={p?.unit} />
                  <NumberInput label="Preço unit. (R$)" value={r.unit_price} onChange={(e) => setRow(r.key, { unit_price: e.target.value })} />
                  <NumberInput label="Desconto (R$)" value={r.discount} onChange={(e) => setRow(r.key, { discount: e.target.value })} />
                  <div className="text-right text-sm font-semibold tabular-nums md:pb-2.5">{brl(lineTotal(r))}</div>
                  <Button size="icon" variant="ghost" onClick={() => setRows(rows.length > 1 ? rows.filter((x) => x.key !== r.key) : [newRow()])} title="Remover">
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                  {p && p.current_qty < parseNum(r.quantity) && (
                    <p className="text-xs text-amber-700 md:col-span-6">Atenção: saldo atual de {p.name} é {num(p.current_qty)} {p.unit}.</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select label="Forma de pagamento *" value={payment} onChange={(e) => setPayment(e.target.value)} options={PAYMENT_METHODS} />
          <NumberInput label="Desconto na venda (R$)" value={discount} onChange={(e) => setDiscount(e.target.value)} hint={`Subtotal: ${brl(subtotal)}`} />
          <div className="flex items-end pb-2">
            <Checkbox label="Pagamento recebido" checked={isPaid} onChange={(v) => { setIsPaid(v); if (!v && !dueDate) setDueDate(addDays(todaySP(), 7)); }} />
          </div>
          {!isPaid && <Input label="Previsão de recebimento *" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} hint="Entra em contas a receber." />}
        </div>
        <Textarea label="Observações" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        {errors.length > 0 && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
export function SaleDetailModal({ sale, onClose, onChanged }: { sale: Sale | null; onClose: () => void; onChanged: () => void }) {
  const { toast, confirm } = useUI();
  const [returning, setReturning] = useState(false);
  const [retQty, setRetQty] = useState<Record<string, string>>({});
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const items = useFetch(async () => {
    if (!sale) return [];
    return must(await supabase.from('sale_items').select('*, products(name, unit, image_path)').eq('sale_id', sale.id)) as SaleItem[];
  }, [sale?.id]);

  useEffect(() => { setReturning(false); setRetQty({}); setRestock(true); setReason(''); }, [sale?.id]);
  if (!sale) return null;

  async function cancel() {
    const r = await confirm({
      title: `Cancelar venda nº ${sale!.sale_number}`,
      message: sale!.stock_from_fair
        ? 'A venda será cancelada e os produtos voltam a ficar disponíveis na feira. A receita será estornada.'
        : 'Os produtos voltarão ao estoque e a receita será cancelada no financeiro. Esta ação não pode ser desfeita.',
      reason: { label: 'Motivo do cancelamento', required: true },
      confirmLabel: 'Cancelar venda',
      danger: true,
    });
    if (r === null) return;
    try {
      await rpc('sale_cancel', { p_id: sale!.id, p_reason: r });
      toast.success('Venda cancelada.');
      onChanged();
      onClose();
    } catch (e) {
      toast.error(e);
    }
  }

  async function doReturn() {
    const list = Object.entries(retQty).map(([id, v]) => ({ sale_item_id: id, quantity: parseNum(v) })).filter((x) => x.quantity > 0);
    if (!list.length) return toast.warning('Informe a quantidade a devolver.');
    if (list.some((x) => Number.isNaN(x.quantity))) return toast.warning('Quantidade inválida.');
    if (!reason.trim()) return toast.warning('Informe o motivo da devolução.');
    setBusy(true);
    try {
      const refund = await rpc<number>('sale_return', { p_id: sale!.id, p_items: list, p_restock: restock, p_reason: reason.trim() });
      toast.success(`Devolução registrada. Valor estornado: ${brl(refund)}.`);
      onChanged();
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  const canChange = sale.status === 'concluida' || sale.status === 'devolvida_parcial';
  return (
    <Modal open onClose={onClose} title={`Venda nº ${sale.sale_number}`} subtitle={fmtDateTime(sale.sale_date)} size="lg"
      footer={
        returning ? (
          <>
            <Button variant="ghost" onClick={() => setReturning(false)}>Voltar</Button>
            <Button onClick={doReturn} loading={busy}>Confirmar devolução</Button>
          </>
        ) : (
          <>
            {canChange && !sale.stock_from_fair && <Button variant="outline" icon={<Undo2 className="h-4 w-4" />} onClick={() => setReturning(true)}>Registrar devolução</Button>}
            {sale.status === 'concluida' && <Button variant="danger" icon={<Ban className="h-4 w-4" />} onClick={cancel}>Cancelar venda</Button>}
            <Button variant="ghost" onClick={onClose}>Fechar</Button>
          </>
        )
      }>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <InfoRow label="Status"><StatusBadge status={sale.status} /></InfoRow>
          <InfoRow label="Origem">{label(SALE_ORIGINS, sale.origin)}{sale.fairs?.name ? ` · ${sale.fairs.name}` : ''}</InfoRow>
          <InfoRow label="Cliente">{sale.customer_name ?? '—'}</InfoRow>
          {sale.customer_phone && <InfoRow label="Telefone">{sale.customer_phone}</InfoRow>}
          {sale.delivery_date && <InfoRow label="Entrega">{fmtDate(sale.delivery_date)}</InfoRow>}
        </div>
        <div>
          <InfoRow label="Pagamento">{label(PAYMENT_METHODS, sale.payment_method)}</InfoRow>
          <InfoRow label="Recebimento">{sale.is_paid ? <Badge tone="green">Recebido</Badge> : <Badge tone="amber">A receber {fmtDate(sale.due_date)}</Badge>}</InfoRow>
          <InfoRow label="Subtotal">{brl(sale.subtotal)}</InfoRow>
          <InfoRow label="Desconto">− {brl(sale.discount)}</InfoRow>
          {sale.returned_amount > 0 && <InfoRow label="Devolvido">− {brl(sale.returned_amount)}</InfoRow>}
          <InfoRow label="Total líquido"><span className="text-lg text-forest">{brl(sale.total - sale.returned_amount)}</span></InfoRow>
        </div>
      </div>
      {sale.cancel_reason && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">Motivo do cancelamento: {sale.cancel_reason}</p>}
      {sale.notes && <p className="mt-3 rounded-lg bg-cream p-2 text-sm text-gray-700">{sale.notes}</p>}

      <div className="mt-4 overflow-x-auto rounded-xl border border-gray-100">
        <table className="w-full text-sm">
          <thead><tr className="bg-white/40 text-left text-[11px] uppercase tracking-wide text-forest-400">
            <th className="px-3 py-2">Produto</th><th className="px-3 py-2 text-right">Qtd.</th><th className="px-3 py-2 text-right">Preço</th>
            <th className="px-3 py-2 text-right">Total</th>{returning && <th className="px-3 py-2 text-right">Devolver</th>}
          </tr></thead>
          <tbody className="divide-y divide-gray-50">
            {(items.data ?? []).map((i) => (
              <tr key={i.id}>
                <td className="px-3 py-2"><div className="flex items-center gap-2.5"><ProductThumb path={(i.products as { image_path?: string | null } | null)?.image_path} name={i.products?.name ?? ''} size={34} /><div>{i.products?.name}{i.returned_qty > 0 && <span className="block text-xs text-amber-700">devolvido: {num(i.returned_qty)}</span>}</div></div></td>
                <td className="px-3 py-2 text-right tabular-nums">{num(i.quantity)} {i.products?.unit}</td>
                <td className="px-3 py-2 text-right tabular-nums">{brl(i.unit_price)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{brl(i.total)}</td>
                {returning && (
                  <td className="px-3 py-2 text-right">
                    <input inputMode="decimal" className="h-8 w-20 rounded-md border border-gray-300 px-2 text-right text-sm" placeholder="0"
                      disabled={i.quantity - i.returned_qty <= 0}
                      value={retQty[i.id] ?? ''} onChange={(e) => setRetQty({ ...retQty, [i.id]: e.target.value })} />
                    <span className="block text-[10px] text-gray-500">máx. {num(i.quantity - i.returned_qty)}</span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {returning && (
        <div className="mt-4 space-y-3 rounded-xl border border-gold-200 bg-gold-50/50 p-4">
          <Checkbox label="Devolver os produtos ao estoque" hint="Desmarque se os produtos voltaram danificados (serão registrados como perda)." checked={restock} onChange={setRestock} />
          <Textarea label="Motivo da devolução *" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
          <p className="text-xs text-gray-600">Se a venda já foi recebida, o reembolso é lançado como saída no financeiro; se ainda está a receber, o valor pendente é reduzido.</p>
        </div>
      )}
    </Modal>
  );
}
