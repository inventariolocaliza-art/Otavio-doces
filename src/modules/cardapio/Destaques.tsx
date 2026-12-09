import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Pause, Play, ArrowDownRight, Store, Cake } from 'lucide-react';
import { productPhotoUrl } from '@/lib/productPhotos';
import { brl, num } from '@/lib/format';

/**
 * Destaque do cardápio: um doce por vez num "prato" que gira ao trocar,
 * título grande, cartão com preço e vitrine, e miniaturas para navegar.
 */

export interface ShowcaseItem {
  id: string; name: string; category: string | null; unit: string; sale_price: number | null;
  image_path: string | null; showcase_qty: number; stock_qty: number; description?: string | null;
}

const AUTOPLAY_MS = 5000;

function Plate({ item, size }: { item: ShowcaseItem; size: 'lg' | 'sm' }) {
  const url = productPhotoUrl(item.image_path);
  const big = size === 'lg';
  return (
    <div className={`rounded-full bg-forest-800 ${big ? 'p-3 shadow-[0_30px_60px_-15px_rgba(21,31,25,0.55)] sm:p-4' : 'p-1 shadow-md'}`}>
      <div className={`overflow-hidden rounded-full ${big ? 'ring-1 ring-white/10' : ''}`}>
        {url
          ? <img src={url} alt={big ? item.name : ''} className="aspect-square w-full object-cover" draggable={false} />
          : <span className="flex aspect-square w-full items-center justify-center bg-gold-100 text-gold-600"><Cake className="h-1/3 w-1/3" strokeWidth={1.2} /></span>}
      </div>
    </div>
  );
}

/** "Brigadeiro gourmet" → ["Brigadeiro", "gourmet"]: última palavra em negrito. */
function splitTitle(name: string): [string, string] {
  const words = name.trim().split(/\s+/);
  if (words.length === 1) return ['', words[0]];
  return [words.slice(0, -1).join(' '), words[words.length - 1]];
}

export function Destaques({ items, onShowInMenu, renderAction }: {
  items: ShowcaseItem[]; onShowInMenu: (id: string) => void; renderAction?: (item: ShowcaseItem) => ReactNode;
}) {
  const reduce = useReducedMotion();
  const [activeId, setActiveId] = useState<string | null>(items[0]?.id ?? null);
  const [dir, setDir] = useState<1 | -1>(1);
  const [playing, setPlaying] = useState(!reduce);
  const [hover, setHover] = useState(false);
  const thumbs = useRef<HTMLDivElement>(null);

  // a lista se atualiza a cada 30 s: mantém o doce selecionado pelo id
  const idx = Math.max(0, items.findIndex((i) => i.id === activeId));
  const item = items[idx];

  const go = useCallback((to: number, d: 1 | -1) => {
    if (!items.length) return;
    const n = (to + items.length) % items.length;
    setDir(d);
    setActiveId(items[n].id);
  }, [items]);
  const next = useCallback(() => go(idx + 1, 1), [go, idx]);
  const prev = useCallback(() => go(idx - 1, -1), [go, idx]);

  useEffect(() => {
    if (!playing || hover || items.length < 2) return;
    const t = setTimeout(next, AUTOPLAY_MS);
    return () => clearTimeout(t);
  }, [playing, hover, next, items.length, activeId]);

  // mantém a miniatura ativa visível
  // (rola só a faixa de miniaturas — scrollIntoView rolaria a página inteira a cada troca)
  useEffect(() => {
    const box = thumbs.current;
    const el = box?.querySelector<HTMLElement>(`[data-id="${activeId}"]`);
    if (!box || !el) return;
    const left = el.offsetLeft - box.offsetLeft - (box.clientWidth - el.clientWidth) / 2;
    box.scrollTo({ left, behavior: reduce ? 'auto' : 'smooth' });
  }, [activeId, reduce]);

  if (!item) return null;
  const [light, bold] = splitTitle(item.name);
  const tagline = item.showcase_qty > 0 ? 'Na vitrine agora' : 'Peça no balcão';

  const plateVariants = {
    enter: (d: number) => (reduce ? { opacity: 0 } : { opacity: 0, rotate: -120 * d, scale: 0.7, x: -60 * d }),
    center: { opacity: 1, rotate: 0, scale: 1, x: 0 },
    exit: (d: number) => (reduce ? { opacity: 0 } : { opacity: 0, rotate: 120 * d, scale: 0.7, x: 60 * d }),
  };
  const textVariants = {
    enter: (d: number) => ({ opacity: 0, y: reduce ? 0 : 24 * d }),
    center: { opacity: 1, y: 0 },
    exit: (d: number) => ({ opacity: 0, y: reduce ? 0 : -24 * d }),
  };
  const spring = { type: 'spring', stiffness: 70, damping: 16 } as const;

  return (
    <section aria-roledescription="carrossel" aria-label="Doces em destaque"
      className="relative overflow-hidden" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {/* pincelada dourada ao fundo */}
      <svg className="pointer-events-none absolute -right-10 top-4 h-[420px] w-[720px] max-w-none opacity-60 lg:right-[18%]" viewBox="0 0 720 420" aria-hidden="true">
        <path d="M40 360 C 160 300, 300 150, 470 70 C 560 28, 650 10, 700 30 C 690 90, 610 150, 520 200 C 380 280, 220 340, 70 400 Z" fill="#E6C993" />
      </svg>

      <div className="relative mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-8 px-4 pt-6 sm:px-6 lg:grid-cols-[auto_1fr_minmax(0,1.15fr)_290px] lg:gap-10">
        {/* pontos verticais */}
        <div className="hidden flex-col items-center gap-3 lg:flex" role="tablist" aria-label="Escolher doce">
          {items.map((it, i) => (
            <button key={it.id} type="button" role="tab" aria-selected={i === idx} aria-label={it.name}
              onClick={() => go(i, i >= idx ? 1 : -1)}
              className={`rounded-full bg-forest transition-all duration-300 ${i === idx ? 'h-7 w-[3px]' : 'h-1 w-1 opacity-40 hover:opacity-80'}`} />
          ))}
        </div>

        {/* prato */}
        <div className="relative mx-auto w-64 sm:w-80 lg:w-[340px]">
          <div className="aspect-square" />
          <AnimatePresence initial={false} custom={dir}>
            <motion.div key={item.id} custom={dir} variants={plateVariants} initial="enter" animate="center" exit="exit"
              transition={reduce ? { duration: 0.2 } : spring} className="absolute inset-0">
              <Plate item={item} size="lg" />
            </motion.div>
          </AnimatePresence>
        </div>

        {/* título */}
        <div className="relative min-h-[170px] text-center lg:min-h-[220px] lg:text-left" aria-live="polite">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div key={item.id} custom={dir} variants={textVariants} initial="enter" animate="center" exit="exit"
              transition={{ duration: reduce ? 0.15 : 0.25, ease: 'easeOut' }}>
              <p className="text-xs font-semibold text-forest">
                <span className="text-gold-600">#{idx + 1}</span> {tagline}
              </p>
              <h2 className="mt-2 font-caps uppercase leading-[0.95] text-forest">
                {light && <span className="block text-4xl font-light tracking-tight sm:text-5xl xl:text-6xl">{light}</span>}
                <span className="block text-4xl font-bold tracking-tight sm:text-5xl xl:text-6xl">{bold}</span>
              </h2>
              {item.category && <p className="mt-3 text-sm text-gray-500">{item.category}</p>}
            </motion.div>
          </AnimatePresence>
          <div className="mt-7 flex items-center justify-center gap-7 text-sm font-medium text-forest lg:justify-start">
            <button type="button" onClick={() => setPlaying((p) => !p)} className="flex items-center gap-2 transition hover:text-gold-700">
              {playing ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              {playing ? 'Pausar' : 'Passar sozinho'}
            </button>
            <button type="button" onClick={() => onShowInMenu(item.id)} className="flex items-center gap-2 transition hover:text-gold-700">
              <ArrowDownRight className="h-4 w-4" /> Ver no cardápio
            </button>
          </div>
        </div>

        {/* cartão */}
        <div className="relative mx-auto w-full max-w-[290px] rounded-3xl bg-white p-5 shadow-[0_20px_50px_-20px_rgba(21,31,25,0.35)] lg:row-span-2">
          <p className="border-b border-gray-100 pb-3 text-center text-xs font-semibold text-forest">Disponível hoje</p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={item.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
              <div className="mt-4 inline-flex rounded-xl bg-gold px-3 py-2 font-caps text-2xl font-bold leading-none text-forest shadow-sm">
                {item.sale_price !== null ? brl(item.sale_price) : 'Consulte'}
              </div>
              {item.unit !== 'un' && <span className="ml-2 text-xs text-gray-500">por {item.unit}</span>}
              <h3 className="mt-4 text-lg font-bold leading-tight text-forest">{item.name}</h3>
              <p className="mt-0.5 text-[11px] text-gray-400">{item.description || 'Otávio Augusto · Doces finos'}</p>
              <div className="mt-4 rounded-2xl bg-gold-50 p-3">
                <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-gold-700"><Store className="h-3 w-3" />Vitrine</p>
                <p className={`mt-1 text-2xl font-bold tabular-nums ${item.showcase_qty > 0 ? 'text-forest' : 'text-gray-300'}`}>
                  {num(item.showcase_qty)}<span className="ml-1 text-xs font-medium text-gray-500">{item.unit}</span>
                </p>
              </div>
              <p className="mt-4 text-sm text-gray-600">
                {item.showcase_qty > 0
                  ? `${num(item.showcase_qty)} ${item.unit} prontos na vitrine para levar agora.`
                  : 'Acabou na vitrine — pergunte no balcão.'}
              </p>
              {renderAction && <div className="mt-4 flex justify-center">{renderAction(item)}</div>}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* miniaturas */}
        <div className="flex items-center gap-2 pb-6 lg:col-span-3 lg:col-start-1 lg:justify-center">
          <button type="button" onClick={prev} aria-label="Doce anterior" className="shrink-0 rounded-full p-2 text-forest transition hover:bg-white">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div ref={thumbs} className="flex min-w-0 gap-2 overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {items.map((it, i) => (
              <button key={it.id} data-id={it.id} type="button" onClick={() => go(i, i >= idx ? 1 : -1)} aria-label={it.name}
                className={`flex w-24 shrink-0 flex-col items-center gap-2 rounded-2xl px-2 pb-3 pt-3 transition sm:w-28 ${i === idx ? 'bg-white shadow-[0_10px_30px_-12px_rgba(21,31,25,0.35)]' : 'opacity-70 hover:opacity-100'}`}>
                <motion.div className="w-14" animate={{ rotate: i === idx && !reduce ? 360 : 0 }} transition={{ duration: 0.8, ease: 'easeInOut' }}>
                  <Plate item={it} size="sm" />
                </motion.div>
                <span className="line-clamp-2 text-center text-[11px] leading-tight text-forest">{it.name}</span>
              </button>
            ))}
          </div>
          <button type="button" onClick={next} aria-label="Próximo doce" className="shrink-0 rounded-full p-2 text-forest transition hover:bg-white">
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>
    </section>
  );
}
