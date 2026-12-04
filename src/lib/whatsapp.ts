import { brl, num } from './format';

/** Só os dígitos; acrescenta o 55 do Brasil quando vier só DDD + número. */
export function waNumber(phone: string | null | undefined): string {
  const d = (phone ?? '').replace(/\D/g, '');
  if (!d) return '';
  return d.length <= 11 ? `55${d}` : d;
}

/** Link que abre a conversa do WhatsApp já com a mensagem escrita. */
export function waLink(phone: string | null | undefined, text: string): string {
  const n = waNumber(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

/** "(11) 99999-8888" a partir dos dígitos. */
export function fmtPhone(phone: string | null | undefined): string {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return phone ?? '';
}

export interface OrderSummary {
  order_number: number | string;
  customer_name: string;
  customer_phone: string;
  fulfillment: string;
  address?: string | null;
  notes?: string | null;
  total: number;
  items: { name: string; unit: string; quantity: number; total: number }[];
}

/** Mensagem do pedido para a loja. */
export function orderMessage(o: OrderSummary): string {
  const lines = [
    `*Novo pedido nº ${o.order_number}* — Otávio Augusto Doces`,
    '',
    ...o.items.map((i) => `• ${num(i.quantity)}${i.unit === 'un' ? 'x' : ` ${i.unit}`} ${i.name} — ${brl(i.total)}`),
    '',
    `*Total: ${brl(o.total)}*`,
    '',
    `Nome: ${o.customer_name}`,
    `Telefone: ${fmtPhone(o.customer_phone)}`,
    o.fulfillment === 'entrega' ? `Entrega em: ${o.address ?? ''}` : 'Vou retirar na loja',
  ];
  if (o.notes) lines.push(`Obs.: ${o.notes}`);
  return lines.join('\n');
}
