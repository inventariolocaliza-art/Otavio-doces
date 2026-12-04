import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, ShoppingBag, Trash2, CheckCircle2, MessageCircle, X, Loader2 } from 'lucide-react';
import { rpc } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { brl, num } from '@/lib/format';
import { orderMessage, waLink, type OrderSummary } from '@/lib/whatsapp';

/**
 * Pedido pelo site: sacola + formulário. O pedido é gravado no sistema (public_order_create)
 * e, em seguida, o cliente envia o resumo para o WhatsApp da loja com um toque.
 */

export interface OrderableItem {
  id: string; name: string; unit: string; sale_price: number | null; showcase_qty: number;
}
export type Cart = Record<string, number>;

const CART_KEY = 'og:cardapio-sacola';

export const canOrder = (i: OrderableItem) => i.sale_price !== null && i.showcase_qty > 0;

/** Sacola guardada no navegador (não se perde ao atualizar a página). */
export function useCart() {
  const [cart, setCart] = useState<Cart>(() => {
    try { return JSON.parse(localStorage.getItem(CART_KEY) ?? '{}') as Cart; } catch { return {}; }
  });
  useEffect(() => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch { /* ignora */ } }, [cart]);
  const setQty = (id: string, q: number) => setCart((c) => {
    const n = { ...c };
    if (q <= 0) delete n[id]; else n[id] = q;
    return n;
  });
  return { cart, setQty, clear: () => setCart({}) };
}

/** Botão "Pedir" / seletor de quantidade usado nas linhas do cardápio e no destaque. */
export function AddButton({ item, qty, onChange, size = 'sm' }: {
  item: OrderableItem; qty: number; onChange: (q: number) => void; size?: 'sm' | 'lg';
}) {
  if (!canOrder(item)) return null;
  const max = item.showcase_qty;
  const big = size === 'lg';
  if (qty <= 0) {
    return (
      <button type="button" onClick={() => onChange(1)}
        className={`inline-flex items-center gap-1.5 rounded-full bg-forest font-semibold text-gold transition hover:bg-forest-600 ${big ? 'px-5 py-2.5 text-sm' : 'px-3 py-1 text-xs'}`}>
        <Plus className={big ? 'h-4 w-4' : 'h-3.5 w-3.5'} /> Pedir
      </button>
    );
  }
  return (
    <span className={`inline-flex items-center rounded-full border border-forest/20 bg-white ${big ? 'text-base' : 'text-sm'}`}>
      <button type="button" onClick={() => onChange(qty - 1)} aria-label={`Tirar um ${item.name}`}
        className={`rounded-full text-forest transition hover:bg-forest-50 ${big ? 'p-2.5' : 'p-1.5'}`}><Minus className="h-3.5 w-3.5" /></button>
      <b className="min-w-[2ch] text-center tabular-nums text-forest">{num(qty)}</b>
      <button type="button" onClick={() => onChange(Math.min(qty + 1, max))} disabled={qty >= max} aria-label={`Mais um ${item.name}`}
        className={`rounded-full text-forest transition hover:bg-forest-50 disabled:opacity-30 ${big ? 'p-2.5' : 'p-1.5'}`}><Plus className="h-3.5 w-3.5" /></button>
    </span>
  );
}

/** Barra fixa no rodapé com o total da sacola. */
export function CartBar({ count, total, onOpen }: { count: number; total: number; onOpen: () => void }) {
  if (count <= 0) return null;
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gold-100 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-gray-500">Total</p>
          <p className="font-bold text-forest">{brl(total)} <span className="text-sm font-normal text-gray-500">/ {count} {count === 1 ? 'item' : 'itens'}</span></p>
        </div>
        <button type="button" onClick={onOpen}
          className="flex items-center gap-2 rounded-lg bg-forest px-6 py-3 text-sm font-semibold text-gold transition hover:bg-forest-600">
          <ShoppingBag className="h-4 w-4" /> Ver sacola
        </button>
      </div>
    </div>
  );
}

const field = 'w-full rounded-xl border border-gold-200 bg-white px-3 py-2.5 text-sm outline-none placeholder:text-gray-400 focus:border-gold-500';

export function OrderSheet({ open, onClose, items, cart, setQty, clear, whatsapp, onPlaced }: {
  open: boolean; onClose: () => void; items: OrderableItem[]; cart: Cart;
  setQty: (id: string, q: number) => void; clear: () => void; whatsapp: string | null; onPlaced: () => void;
}) {
  const [name, setName] = useState(() => localStorage.getItem('og:cliente-nome') ?? '');
  const [phone, setPhone] = useState(() => localStorage.getItem('og:cliente-telefone') ?? '');
  const [fulfillment, setFulfillment] = useState<'retirada' | 'entrega'>('retirada');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<OrderSummary | null>(null);

  useEffect(() => { if (open) setError(''); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const lines = useMemo(() => items
    .filter((i) => cart[i.id] > 0 && canOrder(i))
    .map((i) => {
      const qty = Math.min(cart[i.id], i.showcase_qty);   // a vitrine pode ter diminuído desde que foi para a sacola
      return { item: i, qty, total: Math.round(qty * (i.sale_price ?? 0) * 100) / 100 };
    }), [items, cart]);
  const total = lines.reduce((s, l) => s + l.total, 0);

  if (!open) return null;

  async function submit() {
    setError('');
    if (!lines.length) return setError('Sua sacola está vazia.');
    if (name.trim().length < 2) return setError('Informe seu nome.');
    if (phone.replace(/\D/g, '').length < 10) return setError('Informe seu WhatsApp com DDD.');
    if (fulfillment === 'entrega' && !address.trim()) return setError('Informe o endereço para entrega.');
    setBusy(true);
    try {
      const res = await rpc<{ order_number: number; total: number; items: OrderSummary['items'] }>('public_order_create', {
        p: {
          customer_name: name.trim(), customer_phone: phone, fulfillment, address: address.trim(), notes: notes.trim(),
          items: lines.map((l) => ({ product_id: l.item.id, quantity: l.qty })),
        },
      });
      try { localStorage.setItem('og:cliente-nome', name.trim()); localStorage.setItem('og:cliente-telefone', phone); } catch { /* ignora */ }
      setDone({
        order_number: res.order_number, customer_name: name.trim(), customer_phone: phone, fulfillment,
        address: address.trim(), notes: notes.trim(), total: Number(res.total),
        items: res.items.map((i) => ({ ...i, quantity: Number(i.quantity), total: Number(i.total) })),
      });
      clear();
      setNotes('');
      onPlaced();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  const close = () => { setDone(null); onClose(); };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Seu pedido">
      <div className="absolute inset-0 bg-forest-900/50 backdrop-blur-sm" onClick={close} />
      <div className="relative flex max-h-[94vh] w-full max-w-lg flex-col rounded-t-3xl bg-[#FBF8F1] shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-gold-200 px-6 py-4">
          <h2 className="font-serif text-2xl italic text-forest">{done ? 'Pedido recebido!' : 'Seu pedido'}</h2>
          <button type="button" onClick={close} aria-label="Fechar" className="rounded-full p-2 text-forest hover:bg-white"><X className="h-5 w-5" /></button>
        </div>

        {done ? (
          <div className="overflow-y-auto px-6 py-6 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-forest" strokeWidth={1.4} />
            <p className="mt-3 font-serif text-xl text-forest">Pedido nº {done.order_number}</p>
            <p className="mt-1 text-sm text-gray-600">Já está no nosso sistema. Total de <b>{brl(done.total)}</b>.</p>
            {whatsapp ? (
              <>
                <p className="mt-5 text-sm text-gray-700">Para confirmar, envie o pedido para a gente pelo WhatsApp:</p>
                <a href={waLink(whatsapp, orderMessage(done))} target="_blank" rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#25D366] px-6 py-3 font-semibold text-white shadow-lg transition hover:brightness-95">
                  <MessageCircle className="h-5 w-5" /> Enviar pelo WhatsApp
                </a>
              </>
            ) : (
              <p className="mt-5 text-sm text-gray-700">Vamos entrar em contato pelo seu WhatsApp para confirmar.</p>
            )}
            <button type="button" onClick={close} className="mt-6 block w-full text-sm text-forest-500 underline-offset-2 hover:underline">Voltar ao cardápio</button>
          </div>
        ) : (
          <>
            <div className="space-y-5 overflow-y-auto px-6 py-5">
              {lines.length === 0 ? (
                <p className="py-8 text-center font-serif italic text-gray-500">Sua sacola está vazia. Toque em “Pedir” nos doces.</p>
              ) : (
                <ul className="divide-y divide-gold-100">
                  {lines.map(({ item, qty, total: t }) => (
                    <li key={item.id} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-forest">{item.name}</p>
                        <p className="text-xs text-gray-500">{brl(item.sale_price)}{item.unit !== 'un' ? ` /${item.unit}` : ' cada'}</p>
                      </div>
                      <AddButton item={item} qty={qty} onChange={(q) => setQty(item.id, q)} />
                      <span className="w-20 text-right text-sm font-semibold tabular-nums text-forest">{brl(t)}</span>
                      <button type="button" onClick={() => setQty(item.id, 0)} aria-label={`Tirar ${item.name}`} className="rounded-full p-1.5 text-gray-400 hover:text-red-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid gap-3">
                <input className={field} placeholder="Seu nome *" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
                <input className={field} placeholder="Seu WhatsApp com DDD *" value={phone} onChange={(e) => setPhone(e.target.value)}
                  inputMode="tel" autoComplete="tel" />
                <div className="grid grid-cols-2 gap-2">
                  {(['retirada', 'entrega'] as const).map((f) => (
                    <button key={f} type="button" onClick={() => setFulfillment(f)}
                      className={`rounded-xl border px-3 py-2.5 text-sm transition ${fulfillment === f ? 'border-forest bg-forest text-gold' : 'border-gold-200 bg-white text-forest hover:border-gold-400'}`}>
                      {f === 'retirada' ? 'Vou retirar' : 'Quero entrega'}
                    </button>
                  ))}
                </div>
                {fulfillment === 'entrega' && (
                  <input className={field} placeholder="Endereço completo *" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" />
                )}
                <textarea className={`${field} min-h-[70px]`} placeholder="Observações (horário, recado...)" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            </div>
            <div className="flex items-center gap-3 border-t border-gold-200 px-6 py-4">
              <div className="flex-1">
                <p className="text-[11px] uppercase tracking-wider text-gray-500">Total</p>
                <p className="font-serif text-2xl text-forest">{brl(total)}</p>
              </div>
              <button type="button" onClick={submit} disabled={busy || !lines.length}
                className="inline-flex items-center gap-2 rounded-full bg-gold px-6 py-3 font-semibold text-forest shadow transition hover:bg-gold-500 disabled:opacity-50">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Fazer pedido
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
