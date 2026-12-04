import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShoppingBag } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useUI } from '@/contexts/UIContext';
import { WEB_ORDERS_EVENT } from '@/modules/vendas/PedidosSite';

const POLL_MS = 20_000;

/** Dois toques curtos ("plim-plim") sem precisar de arquivo de áudio. */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.18].forEach((at, i) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = i ? 1320 : 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.35);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.4);
    });
    setTimeout(() => ctx.close(), 1000);
  } catch { /* sem som: tudo bem */ }
}

/**
 * Alerta de pedidos do site: verifica a cada 20 s; quando chega pedido novo toca um som,
 * mostra um aviso e o botão do cabeçalho fica com o número de pedidos novos.
 */
export function OrderAlerts({ compact = false }: { compact?: boolean }) {
  const { hasModule } = useAuth();
  const { toast } = useUI();
  const navigate = useNavigate();
  const [ids, setIds] = useState<string[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const enabled = hasModule('vendas');

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const baseTitle = document.title.replace(/^\(\d+\)\s*/, '');
    async function check() {
      const { data, error } = await supabase.from('web_orders').select('id, order_number, customer_name').eq('status', 'novo');
      if (!alive || error || !data) return;
      const rows = data as { id: string; order_number: number; customer_name: string }[];
      const fresh = seen.current ? rows.filter((r) => !seen.current!.has(r.id)) : [];
      seen.current = new Set([...(seen.current ?? []), ...rows.map((r) => r.id)]);
      setIds(rows.map((r) => r.id));
      document.title = rows.length ? `(${rows.length}) ${baseTitle}` : baseTitle;
      if (fresh.length) {
        chime();
        toast.info(fresh.length === 1
          ? `Novo pedido pelo site: nº ${fresh[0].order_number} — ${fresh[0].customer_name}`
          : `${fresh.length} pedidos novos pelo site.`);
        window.dispatchEvent(new Event(WEB_ORDERS_EVENT));
      }
    }
    check();
    const t = setInterval(check, POLL_MS);
    const onChange = () => check();
    window.addEventListener(WEB_ORDERS_EVENT + ':mudou', onChange);
    return () => { alive = false; clearInterval(t); window.removeEventListener(WEB_ORDERS_EVENT + ':mudou', onChange); document.title = baseTitle; };
  }, [enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!enabled) return null;
  const n = ids.length;
  return (
    <button type="button" onClick={() => navigate('/vendas?aba=pedidos')}
      title={n ? `${n} pedido(s) novo(s) pelo site` : 'Pedidos do site'} aria-label="Pedidos do site"
      className={`relative shrink-0 rounded-full p-2 transition ${n ? 'bg-gold text-forest shadow animate-pulse' : 'text-forest/70 hover:bg-forest/10 hover:text-forest'} ${compact ? '' : 'p-2.5'}`}>
      <ShoppingBag className="h-5 w-5" />
      {n > 0 && <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{n}</span>}
    </button>
  );
}
