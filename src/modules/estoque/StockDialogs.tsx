import { useEffect, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, SlidersHorizontal } from 'lucide-react';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Product, StockMovement } from '@/lib/types';
import { MOVEMENT_TYPES } from '@/lib/constants';
import { brl, fmtDateTime, num, parseNum } from '@/lib/format';
import { useUI } from '@/contexts/UIContext';
import { useFetch } from '@/hooks/useFetch';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { NumberInput, Textarea } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';

type Kind = 'entrada' | 'saida' | 'ajuste';

export function StockMoveModal({ product, onClose, onDone }: { product: Product | null; onClose: () => void; onDone: () => void }) {
  const { toast, withStock, confirm } = useUI();
  const [kind, setKind] = useState<Kind>('entrada');
  const [qty, setQty] = useState('');
  const [cost, setCost] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setKind('entrada');
    setQty('');
    setCost('');
    setNotes('');
    setErr(null);
  }, [product]);

  if (!product) return null;

  async function submit() {
    const q = parseNum(qty);
    if (Number.isNaN(q) || q < 0 || (kind !== 'ajuste' && q === 0)) return setErr('Informe uma quantidade válida.');
    const c = cost === '' ? null : parseNum(cost);
    if (c !== null && (Number.isNaN(c) || c < 0)) return setErr('Custo inválido.');
    if (kind === 'ajuste' && !notes.trim()) return setErr('Informe o motivo do ajuste.');
    setErr(null);
    if (kind === 'ajuste') {
      const ok = await confirm({
        title: 'Confirmar ajuste de estoque',
        message: `O saldo de "${product!.name}" passará de ${num(product!.current_qty)} para ${num(q)} ${product!.unit}. Esta operação fica registrada no histórico.`,
        confirmLabel: 'Ajustar',
      });
      if (ok === null) return;
    }
    setBusy(true);
    try {
      const res = await withStock((allow) =>
        rpc('stock_manual_move', {
          p_product: product!.id, p_kind: kind, p_qty: q, p_unit_cost: kind === 'entrada' ? c : null,
          p_notes: notes.trim() || null, p_allow_negative: allow,
        }),
      );
      if (res === undefined) return;
      toast.success('Movimentação registrada.');
      onDone();
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  const kinds: { k: Kind; label: string; icon: typeof ArrowUpCircle; desc: string }[] = [
    { k: 'entrada', label: 'Entrada', icon: ArrowDownCircle, desc: 'Recebimento avulso (sem compra registrada)' },
    { k: 'saida', label: 'Saída', icon: ArrowUpCircle, desc: 'Uso interno, consumo, doação...' },
    { k: 'ajuste', label: 'Ajuste', icon: SlidersHorizontal, desc: 'Corrigir o saldo para o valor real' },
  ];

  return (
    <Modal
      open
      onClose={onClose}
      title="Movimentar estoque"
      subtitle={`${product.name} · saldo atual ${num(product.current_qty)} ${product.unit}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={submit} loading={busy}>Registrar</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {kinds.map(({ k, label, icon: Icon }) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-sm transition ${
                kind === k ? 'border-forest bg-forest text-gold' : 'border-gray-200 text-gray-600 hover:border-forest-300'
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-500">{kinds.find((x) => x.k === kind)?.desc}. Para compras, use o módulo Compras; para perdas, Desperdícios.</p>
        <NumberInput
          label={kind === 'ajuste' ? 'Novo saldo correto *' : 'Quantidade *'}
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          suffix={product.unit}
          autoFocus
        />
        {kind === 'entrada' && (
          <NumberInput label="Custo unitário (R$)" value={cost} onChange={(e) => setCost(e.target.value)}
            hint={`Opcional. Se informado, recalcula o custo médio (atual: ${brl(product.avg_cost)}).`} />
        )}
        <Textarea label={kind === 'ajuste' ? 'Motivo do ajuste *' : 'Observação'} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      </div>
    </Modal>
  );
}

export function HistoryModal({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const { data, loading, error } = useFetch(async () => {
    if (!product) return [];
    return must(
      await supabase.from('stock_movements').select('*').eq('product_id', product.id).order('created_at', { ascending: false }).limit(500),
    ) as StockMovement[];
  }, [product?.id]);
  if (!product) return null;
  return (
    <Modal open onClose={onClose} title={`Histórico — ${product.name}`} subtitle="Todas as movimentações deste item" size="xl">
      <DataTable
        rows={data}
        loading={loading}
        error={error}
        rowKey={(r) => r.id}
        pageSize={20}
        columns={[
          { key: 'd', header: 'Data', render: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.created_at)}</span> },
          { key: 't', header: 'Tipo', render: (r) => MOVEMENT_TYPES[r.movement_type] ?? r.movement_type },
          {
            key: 'q', header: 'Quantidade', align: 'right',
            render: (r) => <span className={`tabular-nums font-medium ${r.quantity > 0 ? 'text-emerald-700' : 'text-red-600'}`}>{r.quantity > 0 ? '+' : ''}{num(r.quantity)}</span>,
          },
          { key: 'c', header: 'Custo unit.', align: 'right', hideOnMobile: true, render: (r) => <span className="tabular-nums">{brl(r.unit_cost)}</span> },
          { key: 'b', header: 'Saldo', align: 'right', render: (r) => <span className="tabular-nums">{num(r.balance_after)}</span> },
          { key: 'n', header: 'Observação', hideOnMobile: true, render: (r) => <span className="text-xs text-gray-600">{r.notes ?? '—'}</span> },
        ]}
      />
    </Modal>
  );
}

// ------------------------------------------------------------------ Vitrine
type ShowKind = 'repor' | 'retirar' | 'contagem';

/** Produtos que podem ir para a vitrine (e aparecem no cardápio público). */
export const isSellable = (p: Pick<Product, 'kind'>) => p.kind === 'produto_acabado' || p.kind === 'mercadoria';

export function ShowcaseModal({ product, onClose, onDone }: { product: Product | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useUI();
  const [kind, setKind] = useState<ShowKind>('repor');
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setKind('repor'); setQty(''); setNotes(''); setErr(null); }, [product]);

  if (!product) return null;
  const total = Math.max(0, Number(product.current_qty));
  const show = Number(product.showcase_qty) || 0;
  const stock = total - show;

  async function submit() {
    const q = parseNum(qty);
    if (Number.isNaN(q) || q < 0 || (kind !== 'contagem' && q === 0)) return setErr('Informe uma quantidade válida.');
    if (kind === 'repor' && q > stock) return setErr(`O estoque tem só ${num(stock)} ${product!.unit}.`);
    if (kind === 'retirar' && q > show) return setErr(`A vitrine tem só ${num(show)} ${product!.unit}.`);
    if (kind === 'contagem' && q > total) return setErr(`O saldo total é ${num(total)} ${product!.unit}. Ajuste o estoque primeiro.`);
    setErr(null);
    setBusy(true);
    try {
      await rpc('showcase_move', { p_product: product!.id, p_kind: kind, p_qty: q, p_notes: notes.trim() || null });
      toast.success('Vitrine atualizada.');
      onDone();
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  const kinds: { k: ShowKind; label: string; icon: typeof ArrowUpCircle; desc: string }[] = [
    { k: 'repor', label: 'Repor', icon: ArrowUpCircle, desc: 'Levar do estoque para a vitrine' },
    { k: 'retirar', label: 'Retirar', icon: ArrowDownCircle, desc: 'Voltar da vitrine para o estoque' },
    { k: 'contagem', label: 'Contar', icon: SlidersHorizontal, desc: 'Informar quanto há de fato na vitrine (o resto fica no estoque)' },
  ];
  const q = parseNum(qty);
  const after = Number.isNaN(q) ? null : kind === 'repor' ? show + q : kind === 'retirar' ? show - q : q;

  return (
    <Modal open onClose={onClose} title="Vitrine" subtitle={product.name}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={submit} loading={busy}>Registrar</Button></>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-xl bg-gold-50 p-3">
            <p className="text-xs uppercase tracking-wide text-gold-700">Na vitrine</p>
            <p className="text-2xl font-bold tabular-nums text-forest">{num(show)} <span className="text-sm font-normal text-gray-500">{product.unit}</span></p>
          </div>
          <div className="rounded-xl bg-forest-50 p-3">
            <p className="text-xs uppercase tracking-wide text-forest-500">No estoque</p>
            <p className="text-2xl font-bold tabular-nums text-forest">{num(stock)} <span className="text-sm font-normal text-gray-500">{product.unit}</span></p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {kinds.map(({ k, label, icon: Icon }) => (
            <button key={k} onClick={() => setKind(k)}
              className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-sm transition ${kind === k ? 'border-forest bg-forest text-gold' : 'border-gray-200 text-gray-600 hover:border-forest-300'}`}>
              <Icon className="h-5 w-5" />{label}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-500">{kinds.find((x) => x.k === kind)?.desc}. O saldo total não muda.</p>
        <NumberInput label={kind === 'contagem' ? 'Quantidade na vitrine agora *' : 'Quantidade *'} value={qty}
          onChange={(e) => setQty(e.target.value)} suffix={product.unit} autoFocus
          hint={after !== null && qty !== '' && after >= 0 && after <= total
            ? `Ficará: vitrine ${num(after)} · estoque ${num(total - after)} ${product.unit}` : undefined} />
        <Textarea label="Observação" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
      </div>
    </Modal>
  );
}
