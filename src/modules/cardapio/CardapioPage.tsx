import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, RefreshCw, Store, Cake, WifiOff, X } from 'lucide-react';
import { rpc } from '@/lib/supabase';
import { productPhotoUrl } from '@/lib/productPhotos';
import { brl, fmtTime, TZ } from '@/lib/format';
import { LogoMark } from '@/components/brand/Logo';
import { Destaques } from './Destaques';
import { AddButton, CartBar, OrderSheet, canOrder, useCart } from './Pedido';

/**
 * CARDÁPIO PÚBLICO — abre sem login (rota /cardapio).
 * Mostra, para cada produto à venda, quanto há na VITRINE (a quantidade do estoque não aparece).
 * Lê só a função public_menu() do banco (sem custos nem dados internos) e se atualiza sozinho.
 */

interface MenuItem {
  id: string; name: string; category: string | null; unit: string; sale_price: number | null;
  image_path: string | null; showcase_qty: number; stock_qty: number; updated_at: string; description: string | null;
  featured: boolean;
}

const REFRESH_MS = 30_000;
const NO_CATEGORY = 'Outras delícias';

const soldOut = (i: MenuItem) => i.showcase_qty <= 0 && i.stock_qty <= 0;
const slug = (s: string) => 'cat-' + s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');

function Photo({ item, className }: { item: MenuItem; className: string }) {
  const url = productPhotoUrl(item.image_path);
  return url
    ? <img src={url} alt="" loading="lazy" className={`${className} object-cover ${soldOut(item) ? 'grayscale' : ''}`} />
    : <span className={`${className} flex items-center justify-center bg-gradient-to-br from-gold-50 to-gold-100 text-gold-500`}><Cake className="h-1/3 w-1/3" strokeWidth={1.2} /></span>;
}

/** "Vitrine 4" — ou "Esgotado". */
function Availability({ item }: { item: MenuItem }) {
  if (soldOut(item)) return <p className="font-serif text-sm italic text-red-700">Esgotado por hoje</p>;
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium uppercase tracking-[0.12em]">
      <span className={`flex items-center gap-1.5 ${item.showcase_qty > 0 ? 'text-forest' : 'text-gold-700'}`}>
        <Store className="h-3.5 w-3.5" aria-hidden="true" />
        {item.showcase_qty > 0 ? 'Na vitrine' : <>Vitrine <span className="normal-case tracking-normal italic">· repor</span></>}
      </span>
    </p>
  );
}

/** Cartão de produto estilo app de delivery: texto à esquerda, foto quadrada à direita. */
function MenuRow({ item, qty, onQty, ordering }: { item: MenuItem; qty: number; onQty: (q: number) => void; ordering: boolean }) {
  return (
    <li id={`doce-${item.id}`} className={`flex scroll-mt-36 gap-4 rounded-xl border border-gold-100 bg-white p-4 shadow-sm transition-colors duration-700 hover:border-gold-300 ${soldOut(item) ? 'opacity-50' : ''}`}>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 className="text-base font-semibold leading-snug text-forest">{item.name}</h3>
        {item.description && <p className="line-clamp-3 text-sm leading-snug text-gray-500">{item.description}</p>}
        <Availability item={item} />
        <p className="mt-auto pt-2 text-base font-semibold text-gold-700">
          {item.sale_price !== null ? brl(item.sale_price) : 'consulte'}
          {item.unit !== 'un' && <span className="text-sm font-normal text-gray-500"> /{item.unit}</span>}
        </p>
        {ordering && <div><AddButton item={item} qty={qty} onChange={onQty} /></div>}
      </div>
      <Photo item={item} className="h-24 w-24 shrink-0 rounded-lg sm:h-28 sm:w-28" />
    </li>
  );
}

export default function CardapioPage() {
  const [items, setItems] = useState<MenuItem[] | null>(null);
  const [error, setError] = useState(false);
  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [hideSoldOut, setHideSoldOut] = useState(false);
  const [store, setStore] = useState<{ whatsapp_number: string | null; accept_orders: boolean } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { cart, setQty, clear } = useCart();
  const [activeCat, setActiveCat] = useState<string | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      const data = await rpc<MenuItem[]>('public_menu');
      setItems((data ?? []).map((d) => ({
        ...d, showcase_qty: Number(d.showcase_qty), stock_qty: Number(d.stock_qty),
        sale_price: d.sale_price === null ? null : Number(d.sale_price),
      })));
      setLoadedAt(new Date().toISOString());
      rpc<{ whatsapp_number: string | null; accept_orders: boolean }[]>('public_store_info')
        .then((r) => setStore(r?.[0] ?? null)).catch(() => undefined);
      setError(false);
    } catch {
      setError(true);   // mantém a última lista na tela
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    document.title = 'Cardápio · Otávio Augusto Doces';
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  const all = useMemo(() => items ?? [], [items]);
  // destaque: os escolhidos no Estoque (estrela); sem nenhum escolhido, vitrine primeiro e depois estoque
  const featured = useMemo(() => {
    const picked = all.filter((i) => i.featured && !soldOut(i));
    return picked.length ? picked : [
      ...all.filter((i) => i.showcase_qty > 0),
      ...all.filter((i) => i.showcase_qty <= 0 && i.stock_qty > 0),
    ];
  }, [all]);
  const available = all.filter((i) => !soldOut(i)).length;
  const ordering = store?.accept_orders ?? false;
  const cartLines = all.filter((i) => cart[i.id] > 0 && canOrder(i));
  const cartCount = cartLines.reduce((s, i) => s + Math.min(cart[i.id], i.showcase_qty), 0);
  const cartTotal = cartLines.reduce((s, i) => s + Math.min(cart[i.id], i.showcase_qty) * (i.sale_price ?? 0), 0);

  /** "Ver no cardápio": rola até o doce e o destaca por um instante. */
  const showInMenu = useCallback((id: string) => {
    setSearch('');
    setHideSoldOut(false);
    requestAnimationFrame(() => {
      const el = document.getElementById(`doce-${id}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('bg-gold-100');
      setTimeout(() => el.classList.remove('bg-gold-100'), 1600);
    });
  }, []);

  const groups = useMemo(() => {
    const s = search.trim().toLowerCase();
    const m = new Map<string, MenuItem[]>();
    (items ?? [])
      .filter((i) => (!s || i.name.toLowerCase().includes(s)) && (!hideSoldOut || !soldOut(i)))
      .forEach((i) => {
        const k = i.category ?? NO_CATEGORY;
        if (!m.has(k)) m.set(k, []);
        m.get(k)!.push(i);
      });
    return Array.from(m.entries());
  }, [items, search, hideSoldOut]);

  // marca na barra a categoria que está na tela
  useEffect(() => {
    const onScroll = () => {
      let cur: string | null = groups[0]?.[0] ?? null;
      for (const [c] of groups) {
        const el = document.getElementById(slug(c));
        if (el && el.getBoundingClientRect().top < 160) cur = c;
      }
      setActiveCat(cur);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [groups]);

  const todayRaw = new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const today = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);   // "Segunda-feira, 30 de novembro"

  return (
    <div className="min-h-screen bg-[#EFEADF] text-gray-900">
      {/* Topo */}
      <header className="mx-auto flex max-w-6xl items-center gap-3 px-4 pt-5 sm:px-6">
        <div className="rounded-full bg-forest p-1"><LogoMark size={40} /></div>
        <div className="min-w-0 flex-1">
          <p className="font-caps text-[10px] uppercase tracking-[0.35em] text-gold-700">Otávio Augusto · Doces finos</p>
          <h1 className="font-serif text-xl italic leading-tight text-forest">Cardápio <span className="text-sm not-italic text-gray-500">· {today}</span></h1>
        </div>
        <button type="button" onClick={() => document.getElementById('busca')?.focus()} aria-label="Procurar um doce"
          className="rounded-full p-2 text-forest transition hover:bg-white"><Search className="h-5 w-5" /></button>
        <button type="button" onClick={load} disabled={refreshing} aria-label="Atualizar agora"
          className="flex items-center gap-2 rounded-full p-2 text-[11px] text-forest transition hover:bg-white disabled:opacity-60">
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">{loadedAt ? `Atualizado às ${fmtTime(loadedAt)}` : 'Carregando...'}</span>
        </button>
      </header>

      {/* Destaque: um doce por vez */}
      {featured.length > 0 && (
        <Destaques items={featured} onShowInMenu={showInMenu}
          renderAction={ordering ? (it) => <AddButton item={it} qty={cart[it.id] ?? 0} onChange={(q) => setQty(it.id, q)} size="lg" /> : undefined} />
      )}

      {/* Loja */}
      <section className="mx-auto mt-6 max-w-5xl px-3 sm:px-6">
        <div className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-sm sm:p-5">
          <div className="shrink-0 rounded-full bg-forest p-1.5"><LogoMark size={56} /></div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-forest sm:text-xl">Otávio Augusto Doces</h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-gray-500">
              <span>Doces finos</span><span aria-hidden="true">•</span>
              <span>{available} {available === 1 ? 'disponível' : 'disponíveis'} hoje</span>
            </p>
          </div>
          <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${ordering ? 'hidden bg-forest-50 text-forest sm:inline' : 'bg-red-50 text-red-700'}`}>
            {ordering ? 'Aceitando pedidos' : 'Fechado agora'}
          </span>
        </div>
      </section>

      {/* Barra de categorias + busca (fixa ao rolar) */}
      {items && (
        <nav className="sticky top-0 z-20 mt-4 border-b border-gold-100 bg-[#EFEADF]/95 backdrop-blur">
          <div className="mx-auto max-w-5xl px-3 sm:px-6">
            <div className="flex items-center gap-3 pt-3">
              <label className="relative flex-1">
                <span className="sr-only">Procurar no cardápio</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input id="busca" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar no cardápio"
                  className="w-full rounded-lg border border-gold-100 bg-white py-2.5 pl-9 pr-9 text-sm outline-none placeholder:text-gray-400 focus:border-gold-500" />
                {search && (
                  <button type="button" onClick={() => setSearch('')} aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-gray-400 hover:text-forest"><X className="h-3.5 w-3.5" /></button>
                )}
              </label>
              <label className="flex shrink-0 cursor-pointer items-center gap-2 text-xs text-gray-600">
                <input type="checkbox" checked={hideSoldOut} onChange={(e) => setHideSoldOut(e.target.checked)} className="accent-forest" />
                <span className="hidden sm:inline">Ocultar esgotados</span><span className="sm:hidden">Sem esgotados</span>
              </label>
            </div>
            <div className="-mb-px flex gap-6 overflow-x-auto pt-2 [scrollbar-width:none]">
              {groups.map(([c]) => (
                <a key={c} href={`#${slug(c)}`}
                  onClick={(e) => { e.preventDefault(); document.getElementById(slug(c))?.scrollIntoView({ behavior: 'smooth' }); }}
                  className={`whitespace-nowrap border-b-2 pb-2.5 pt-1 text-sm font-medium transition ${activeCat === c ? 'border-forest text-forest' : 'border-transparent text-gray-500 hover:text-forest'}`}>{c}</a>
              ))}
            </div>
          </div>
        </nav>
      )}

      {/* Produtos */}
      <main className={`mx-auto max-w-5xl px-3 sm:px-6 ${cartCount > 0 ? 'pb-28' : 'pb-12'}`}>
        {error && (
          <p className="mt-4 flex items-center justify-center gap-2 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">
            <WifiOff className="h-4 w-4" />
            {items ? 'Sem conexão no momento — mostrando a última atualização.' : 'Não foi possível carregar o cardápio. Tentando de novo...'}
          </p>
        )}
        {!items && !error && <div className="flex justify-center py-24"><RefreshCw className="h-6 w-6 animate-spin text-gold-600" /></div>}

        {items && groups.length === 0 && (
          <p className="py-16 text-center text-gray-500">
            {all.length === 0 ? 'Em breve, nossas delícias por aqui.' : 'Nenhum doce encontrado.'}
          </p>
        )}

        {groups.map(([category, list]) => (
          <section key={category} id={slug(category)} className="scroll-mt-32 pt-8">
            <h2 className="text-xl font-bold text-forest">{category}</h2>
            <ul className="mt-3 grid gap-3 md:grid-cols-2">
              {list.map((i) => <MenuRow key={i.id} item={i} ordering={ordering} qty={cart[i.id] ?? 0} onQty={(q) => setQty(i.id, q)} />)}
            </ul>
          </section>
        ))}

        {items && (
          <footer className="mt-10 text-center text-xs text-gray-400">
            {ordering && <p className="text-forest-500">Toque em “Pedir” para montar seu pedido — a gente recebe na hora.</p>}
            <p className="mt-1">As quantidades se atualizam sozinhas a cada {REFRESH_MS / 1000} segundos.</p>
          </footer>
        )}
      </main>

      {ordering && <CartBar count={cartCount} total={cartTotal} onOpen={() => setSheetOpen(true)} />}
      <OrderSheet open={sheetOpen} onClose={() => setSheetOpen(false)} items={all} cart={cart} setQty={setQty} clear={clear}
        whatsapp={store?.whatsapp_number ?? null} onPlaced={load} />
    </div>
  );
}
