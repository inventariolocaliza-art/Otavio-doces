import { useEffect, useMemo, useState } from 'react';
import { CheckCheck, ChefHat, MessageCircle, PackageCheck, Ban, ExternalLink, Bike, Store } from 'lucide-react';
import { rpc, supabase, must } from '@/lib/supabase';
import { PAYMENT_METHODS } from '@/lib/constants';
import { brl, fmtDateTime, num } from '@/lib/format';
import { fmtPhone, waLink } from '@/lib/whatsapp';
import { useFetch } from '@/hooks/useFetch';
import { useUI } from '@/contexts/UIContext';
import { Card, StatusBadge, Badge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { Select, Checkbox, Input } from '@/components/ui/Field';
import { InfoRow } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';

/** Pedidos feitos pelo cardápio público (/cardapio). */

export interface WebOrderItem { id: string; product_id: string; product_name: string; unit: string; quantity: number; unit_price: number; total: number }
export interface WebOrder {
  id: string; order_number: number; customer_name: string; customer_phone: string; fulfillment: 'retirada' | 'entrega';
  address: string | null; notes: string | null; total: number; status: string; sale_id: string | null;
  cancel_reason: string | null; created_at: string; updated_at: string; web_order_items?: WebOrderItem[];
}

/** Avisa as telas abertas que chegou pedido novo (disparado pelo alerta do cabeçalho). */
export const WEB_ORDERS_EVENT = 'og:pedidos-site';

const OPEN = ['novo', 'confirmado', 'pronto'];

export function PedidosSiteTab({ onChanged }: { onChanged: () => void }) {
  const [filter, setFilter] = useState<'abertos' | 'todos'>('abertos');
  const [detail, setDetail] = useState<WebOrder | null>(null);

  const orders = useFetch(async () => {
    let q = supabase.from('web_orders').select('*, web_order_items(*)').order('created_at', { ascending: false }).limit(500);
    if (filter === 'abertos') q = q.in('status', OPEN);
    return must(await q) as WebOrder[];
  }, [filter]);

  useEffect(() => {
    const on = () => orders.reload();
    window.addEventListener(WEB_ORDERS_EVENT, on);
    const t = setInterval(() => { if (document.visibilityState === 'visible') orders.reload(); }, 30_000);
    return () => { window.removeEventListener(WEB_ORDERS_EVENT, on); clearInterval(t); };
  }, [orders.reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // mantém o detalhe aberto atualizado depois de uma ação
  const current = useMemo(() => (detail ? (orders.data ?? []).find((o) => o.id === detail.id) ?? detail : null), [detail, orders.data]);
  const reload = () => { orders.reload(); onChanged(); window.dispatchEvent(new Event(WEB_ORDERS_EVENT + ':mudou')); };

  return (
    <Card padded={false}>
      <div className="flex flex-col gap-2 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-600">Pedidos feitos pelos clientes no cardápio do site. Concluir um pedido registra a venda e baixa a vitrine.</p>
        <div className="flex gap-2">
          <Select value={filter} onChange={(e) => setFilter(e.target.value as 'abertos' | 'todos')} wrapClassName="sm:w-44"
            options={[{ value: 'abertos', label: 'Em aberto' }, { value: 'todos', label: 'Todos' }]} />
          <a href={`${import.meta.env.MODE === 'demo' ? '#' : ''}/cardapio`} target="_blank" rel="noopener noreferrer">
            <Button variant="outline" icon={<ExternalLink className="h-4 w-4" />}>Ver site</Button>
          </a>
        </div>
      </div>
      <DataTable
        rows={orders.data}
        loading={orders.loading}
        error={orders.error}
        rowKey={(o) => o.id}
        onRowClick={setDetail}
        empty={filter === 'abertos' ? 'Nenhum pedido em aberto.' : 'Nenhum pedido pelo site ainda.'}
        rowClassName={(o) => (o.status === 'novo' ? 'bg-amber-50/70' : o.status === 'cancelado' ? 'opacity-50' : '')}
        columns={[
          { key: 'n', header: 'Nº', render: (o) => <span className="font-mono text-xs text-gray-500">#{o.order_number}</span> },
          { key: 'd', header: 'Recebido', render: (o) => <span className="whitespace-nowrap text-xs">{fmtDateTime(o.created_at)}</span> },
          { key: 'c', header: 'Cliente', render: (o) => <div><p className="font-medium">{o.customer_name}</p><p className="text-xs text-gray-500">{fmtPhone(o.customer_phone)}</p></div> },
          { key: 'i', header: 'Itens', hideOnMobile: true, render: (o) => <span className="text-xs">{(o.web_order_items ?? []).map((i) => `${num(i.quantity)} ${i.product_name}`).join(', ')}</span> },
          { key: 'f', header: 'Entrega', hideOnMobile: true, render: (o) => o.fulfillment === 'entrega' ? <Badge tone="blue"><Bike className="h-3 w-3" />Entrega</Badge> : <Badge><Store className="h-3 w-3" />Retirada</Badge> },
          { key: 't', header: 'Total', align: 'right', render: (o) => <span className="tabular-nums font-semibold">{brl(o.total)}</span> },
          { key: 's', header: 'Situação', render: (o) => <StatusBadge status={o.status} /> },
        ]}
      />
      {current && <PedidoModal order={current} onClose={() => setDetail(null)} onChanged={reload} />}
    </Card>
  );
}

function PedidoModal({ order, onClose, onChanged }: { order: WebOrder; onClose: () => void; onChanged: () => void }) {
  const { toast, confirm, withStock } = useUI();
  const [busy, setBusy] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [payment, setPayment] = useState('pix');
  const [isPaid, setIsPaid] = useState(true);
  const [dueDate, setDueDate] = useState('');
  const open = OPEN.includes(order.status);

  async function setStatus(status: string) {
    let reason: string | null = null;
    if (status === 'cancelado') {
      reason = await confirm({ title: `Cancelar pedido nº ${order.order_number}`, message: 'O cliente não é avisado automaticamente — combine com ele pelo WhatsApp.', confirmLabel: 'Cancelar pedido', danger: true, reason: { label: 'Motivo *', required: true, placeholder: 'Ex.: cliente desistiu' } });
      if (reason === null) return;
    }
    setBusy(status);
    try {
      await rpc('web_order_set_status', { p_id: order.id, p_status: status, p_reason: reason });
      toast.success(status === 'cancelado' ? 'Pedido cancelado.' : 'Pedido atualizado.');
      onChanged();
      if (status === 'cancelado') onClose();
    } catch (e) { toast.error(e); } finally { setBusy(null); }
  }

  async function complete() {
    if (!isPaid && !dueDate) return toast.error('Informe a data prevista de recebimento.');
    setBusy('concluido');
    try {
      const res = await withStock((allow) => rpc<string>('web_order_complete', {
        p_id: order.id, p_payment_method: payment, p_is_paid: isPaid, p_due_date: isPaid ? null : dueDate, p_allow_negative: allow,
      }));
      if (res === undefined) return;
      toast.success(`Pedido concluído e venda registrada: ${brl(order.total)}.`);
      onChanged();
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(null); }
  }

  const firstName = order.customer_name.split(' ')[0];
  const msgs: { label: string; text: string }[] = [
    { label: 'Confirmar recebimento', text: `Olá, ${firstName}! Recebemos seu pedido nº ${order.order_number} (${brl(order.total)}) na Otávio Augusto Doces. Já vamos preparar! 🍫` },
    { label: 'Avisar que está pronto', text: order.fulfillment === 'entrega'
      ? `Olá, ${firstName}! Seu pedido nº ${order.order_number} saiu para entrega. 🛵`
      : `Olá, ${firstName}! Seu pedido nº ${order.order_number} está pronto para retirada. Te esperamos! 🍬` },
  ];

  return (
    <Modal open onClose={onClose} size="lg" title={`Pedido do site nº ${order.order_number}`} subtitle={`Recebido em ${fmtDateTime(order.created_at)}`}
      footer={open ? (
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" icon={<Ban className="h-4 w-4" />} onClick={() => setStatus('cancelado')} loading={busy === 'cancelado'}>Cancelar pedido</Button>
          <div className="flex flex-wrap gap-2">
            {order.status === 'novo' && <Button variant="outline" icon={<CheckCheck className="h-4 w-4" />} onClick={() => setStatus('confirmado')} loading={busy === 'confirmado'}>Confirmar</Button>}
            {order.status !== 'pronto' && <Button variant="outline" icon={<ChefHat className="h-4 w-4" />} onClick={() => setStatus('pronto')} loading={busy === 'pronto'}>Está pronto</Button>}
            {!finishing
              ? <Button icon={<PackageCheck className="h-4 w-4" />} onClick={() => setFinishing(true)}>Concluir e registrar venda</Button>
              : <Button icon={<PackageCheck className="h-4 w-4" />} onClick={complete} loading={busy === 'concluido'}>Registrar venda de {brl(order.total)}</Button>}
          </div>
        </div>
      ) : <Button variant="ghost" onClick={onClose}>Fechar</Button>}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={order.status} />
          {order.fulfillment === 'entrega' ? <Badge tone="blue"><Bike className="h-3 w-3" />Entrega</Badge> : <Badge><Store className="h-3 w-3" />Retirada na loja</Badge>}
        </div>
        <div className="grid gap-x-6 sm:grid-cols-2">
          <InfoRow label="Cliente">{order.customer_name}</InfoRow>
          <InfoRow label="WhatsApp">{fmtPhone(order.customer_phone)}</InfoRow>
          {order.fulfillment === 'entrega' && <InfoRow label="Endereço">{order.address}</InfoRow>}
          {order.notes && <InfoRow label="Observações">{order.notes}</InfoRow>}
          {order.cancel_reason && <InfoRow label="Motivo do cancelamento">{order.cancel_reason}</InfoRow>}
        </div>

        <div className="overflow-hidden rounded-xl border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500"><tr><th className="px-3 py-2 text-left">Doce</th><th className="px-3 py-2 text-right">Qtd.</th><th className="px-3 py-2 text-right">Preço</th><th className="px-3 py-2 text-right">Total</th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {(order.web_order_items ?? []).map((i) => (
                <tr key={i.id}><td className="px-3 py-2">{i.product_name}</td><td className="px-3 py-2 text-right tabular-nums">{num(i.quantity)} {i.unit}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{brl(i.unit_price)}</td><td className="px-3 py-2 text-right font-medium tabular-nums">{brl(i.total)}</td></tr>
              ))}
            </tbody>
            <tfoot><tr className="bg-cream/60"><td colSpan={3} className="px-3 py-2 text-right font-semibold">Total</td><td className="px-3 py-2 text-right font-serif text-lg text-forest">{brl(order.total)}</td></tr></tfoot>
          </table>
        </div>

        <div>
          <p className="mb-2 text-sm font-medium text-forest">Falar com o cliente</p>
          <div className="flex flex-wrap gap-2">
            {msgs.map((m) => (
              <a key={m.label} href={waLink(order.customer_phone, m.text)} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366]/10 px-3 py-2 text-xs font-semibold text-[#128C4A] hover:bg-[#25D366]/20">
                <MessageCircle className="h-4 w-4" />{m.label}
              </a>
            ))}
          </div>
        </div>

        {open && finishing && (
          <div className="space-y-3 rounded-xl border border-gold-200 bg-gold-50/50 p-4">
            <p className="text-sm font-medium text-forest">Registrar a venda deste pedido</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select label="Forma de pagamento" value={payment} onChange={(e) => setPayment(e.target.value)} options={PAYMENT_METHODS} />
              {!isPaid && <Input label="Recebimento previsto *" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />}
            </div>
            <Checkbox label="Já foi pago" checked={isPaid} onChange={setIsPaid} />
            <p className="text-xs text-gray-500">A venda entra como {order.fulfillment === 'entrega' ? 'delivery' : 'encomenda'}, baixa a vitrine e lança a receita no financeiro.</p>
          </div>
        )}
      </div>
    </Modal>
  );
}
