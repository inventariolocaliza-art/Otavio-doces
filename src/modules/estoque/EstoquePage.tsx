import { useMemo, useState } from 'react';
import { useUrlAction } from '@/hooks/useUrlAction';
import { Package, Plus, AlertTriangle, CalendarClock, Coins, Pencil, History, ArrowLeftRight, Boxes, List, LayoutGrid, Store, ExternalLink, Power, Star } from 'lucide-react';
import { supabase, must } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { useFetch } from '@/hooks/useFetch';
import { useAuth } from '@/contexts/AuthContext';
import { useUI } from '@/contexts/UIContext';
import type { Product } from '@/lib/types';
import { PRODUCT_KINDS, label } from '@/lib/constants';
import { brl, daysUntil, fmtDate, num } from '@/lib/format';
import { useCategories, useProducts, useSuppliers } from '@/hooks/useLookups';
import { Badge, Card, StatCard } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { PageHeader, SearchInput, Tabs } from '@/components/ui/Misc';
import { Checkbox, Select } from '@/components/ui/Field';
import { ProductForm } from './ProductForm';
import { HistoryModal, ShowcaseModal, StockMoveModal, isSellable } from './StockDialogs';
import { CategoriesTab, InventoryTab, MovementsTab } from './EstoqueTabs';
import { Modal } from '@/components/ui/Modal';
import { ProductThumb } from '@/components/ui/ProductThumb';
import { productPhotoUrl } from '@/lib/productPhotos';
import { Spinner } from '@/components/ui/Misc';

/** "vitrine 4 · estoque 8" para produtos à venda */
function SplitLine({ p }: { p: Product }) {
  if (!isSellable(p)) return null;
  const show = Number(p.showcase_qty) || 0;
  const stock = Math.max(0, Number(p.current_qty)) - show;
  return (
    <span className="block whitespace-nowrap text-[11px] font-normal text-gray-500">
      vitrine <b className={show > 0 ? 'text-gold-700' : 'text-red-600'}>{num(show)}</b> · estoque <b className="text-forest">{num(stock)}</b>
    </span>
  );
}

/** Endereço do cardápio público (na demonstração as rotas usam "#"). */
function cardapioUrl() {
  return import.meta.env.MODE === 'demo' ? `${location.href.split('#')[0]}#/cardapio` : `${location.origin}/cardapio`;
}

/** Estrela: liga/desliga o produto nos destaques do cardápio. */
function FeatureButton({ p, onDone }: { p: Product; onDone: () => void }) {
  const { toast } = useUI();
  const [busy, setBusy] = useState(false);
  if (!isSellable(p)) return null;
  async function toggle() {
    setBusy(true);
    const { error } = await supabase.from('products').update({ featured: !p.featured }).eq('id', p.id);
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(p.featured ? `${p.name} saiu dos destaques.` : `${p.name} entrou nos destaques do cardápio.`);
    onDone();
  }
  return (
    <Button size="icon" variant="ghost" onClick={toggle} disabled={busy || !p.active} aria-pressed={p.featured}
      title={p.featured ? 'Tirar dos destaques do cardápio' : 'Colocar nos destaques do cardápio'}>
      <Star className={`h-4 w-4 ${p.featured ? 'fill-gold text-gold-700' : ''}`} />
    </Button>
  );
}

function Gallery({ products, loading, onPhoto, onMove, onEdit, onShowcase, onFeatured }: {
  products: Product[]; loading: boolean; onPhoto: (p: Product) => void; onMove: (p: Product) => void; onEdit: (p: Product) => void;
  onShowcase: (p: Product) => void; onFeatured: () => void;
}) {
  if (loading) return <Spinner />;
  if (!products.length) return <p className="p-10 text-center text-sm text-gray-500">Nenhum produto encontrado.</p>;
  return (
    <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {products.map((p) => {
        const isLow = p.min_qty > 0 && p.current_qty <= p.min_qty;
        const url = productPhotoUrl(p.image_path);
        return (
          <div key={p.id} className={`group overflow-hidden glass transition hover:-translate-y-0.5 hover:shadow-[0_12px_40px_rgba(41,59,49,0.16)] ${p.active ? '' : 'opacity-50'}`}>
            <button type="button" onClick={() => (url ? onPhoto(p) : onEdit(p))} className="relative block aspect-square w-full overflow-hidden bg-gradient-to-br from-cream to-gold-100"
              aria-label={url ? `Ver foto de ${p.name}` : `Adicionar foto a ${p.name}`}>
              {url ? <img src={url} alt={p.name} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                : <span className="flex h-full flex-col items-center justify-center gap-1 text-gold-600"><Package className="h-10 w-10" strokeWidth={1.2} /><span className="text-[11px]">adicionar foto</span></span>}
              <span className="absolute left-2 top-2"><Badge tone="gold">{label(PRODUCT_KINDS, p.kind)}</Badge></span>
              {isLow && <span className="absolute right-2 top-2"><Badge tone="red"><AlertTriangle className="h-3 w-3" />baixo</Badge></span>}
            </button>
            <div className="p-3">
              <p className="truncate text-sm font-semibold text-forest" title={p.name}>{p.name}</p>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className={`text-sm font-bold tabular-nums ${isLow ? 'text-red-600' : 'text-forest'}`}>{num(p.current_qty)} {p.unit}</span>
                <span className="text-xs text-gray-500 tabular-nums">{brl(p.avg_cost)}/{p.unit}</span>
              </div>
              <SplitLine p={p} />
              <div className="mt-2 flex gap-1">
                <Button size="sm" variant="subtle" className="flex-1" icon={<ArrowLeftRight className="h-3.5 w-3.5" />} onClick={() => onMove(p)} disabled={!p.active}>Movimentar</Button>
                {isSellable(p) && <Button size="icon" variant="ghost" title="Vitrine" onClick={() => onShowcase(p)} disabled={!p.active}><Store className="h-4 w-4" /></Button>}
                <FeatureButton p={p} onDone={onFeatured} />
                <Button size="icon" variant="ghost" title="Editar" onClick={() => onEdit(p)}><Pencil className="h-4 w-4" /></Button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Abre/fecha o cardápio online para pedidos (store_settings.accept_orders). */
function StoreToggle() {
  const { hasModule } = useAuth();
  const { toast } = useUI();
  const [busy, setBusy] = useState(false);
  const settings = useFetch(async () => (must(await supabase.from('store_settings').select('accept_orders').eq('id', 1)) as { accept_orders: boolean }[])[0] ?? null, []);
  // mesma regra do banco: só quem tem Configurações pode alterar
  if (!hasModule('configuracoes') || !settings.data) return null;
  const open = settings.data.accept_orders;

  async function toggle() {
    setBusy(true);
    const { error } = await supabase.from('store_settings').update({ accept_orders: !open, updated_at: new Date().toISOString() }).eq('id', 1);
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success(open ? 'Cardápio fechado: os clientes não conseguem pedir.' : 'Cardápio aberto: já pode receber pedidos.');
    settings.reload();
  }

  return (
    <Button variant="outline" loading={busy} onClick={toggle} title={open ? 'Clique para fechar' : 'Clique para abrir'}
      icon={<Power className={`h-4 w-4 ${open ? 'text-emerald-600' : 'text-red-600'}`} />}>
      {open ? 'Cardápio aberto' : 'Cardápio fechado'}
    </Button>
  );
}

type Tab = 'produtos' | 'movimentacoes' | 'inventario' | 'alertas' | 'categorias';

export default function EstoquePage() {
  const [tab, setTab] = useState<Tab>('produtos');
  const [showInactive, setShowInactive] = useState(false);
  const products = useProducts({ includeInactive: true });
  const categories = useCategories();
  const suppliers = useSuppliers();

  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [cat, setCat] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  useUrlAction({ acao: () => { setEditing(null); setFormOpen(true); }, aba: (v) => setTab(v as Tab) });
  const [moving, setMoving] = useState<Product | null>(null);
  const [showcase, setShowcase] = useState<Product | null>(null);
  const [history, setHistory] = useState<Product | null>(null);
  const [viewPhoto, setViewPhoto] = useState<Product | null>(null);
  const [layout, setLayout] = useState<'lista' | 'galeria'>(() => {
    try { return (localStorage.getItem('og:estoque-layout') as 'lista' | 'galeria') || 'lista'; } catch { return 'lista'; }
  });
  const changeLayout = (l: 'lista' | 'galeria') => { setLayout(l); try { localStorage.setItem('og:estoque-layout', l); } catch { /* ignora */ } };

  const all = products.data ?? [];
  const active = all.filter((p) => p.active);
  const low = active.filter((p) => p.min_qty > 0 && p.current_qty <= p.min_qty);
  const expiring = active.filter((p) => p.expiry_date && p.current_qty > 0 && daysUntil(p.expiry_date) <= 7);
  const stockValue = active.reduce((s, p) => s + Math.max(0, p.current_qty) * p.avg_cost, 0);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return all.filter(
      (p) =>
        (showInactive || p.active) &&
        (!kind || p.kind === kind) &&
        (!cat || p.category_id === cat) &&
        (!s || p.name.toLowerCase().includes(s) || (p.sku ?? '').toLowerCase().includes(s)),
    );
  }, [all, search, kind, cat, showInactive]);

  const reload = () => products.reload();

  return (
    <div>
      <PageHeader
        title="Estoque"
        subtitle="Mercadorias, ingredientes, embalagens e produtos acabados"
        actions={
          <>
            <StoreToggle />
            <Button variant="outline" icon={<ExternalLink className="h-4 w-4" />} onClick={() => window.open(cardapioUrl(), '_blank', 'noopener')}>Ver cardápio</Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => { setEditing(null); setFormOpen(true); }}>Novo produto</Button>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Itens ativos" value={num(active.length, 0)} icon={Boxes} tone="forest" />
        <StatCard label="Valor em estoque" value={brl(stockValue)} icon={Coins} highlight />
        <StatCard label="Estoque baixo" value={num(low.length, 0)} icon={AlertTriangle} tone={low.length ? 'red' : 'green'} onClick={() => setTab('alertas')} />
        <StatCard label="Vencendo (7 dias)" value={num(expiring.length, 0)} icon={CalendarClock} tone={expiring.length ? 'amber' : 'green'} onClick={() => setTab('alertas')} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'produtos', label: 'Produtos' },
          { value: 'movimentacoes', label: 'Movimentações' },
          { value: 'inventario', label: 'Inventário físico' },
          { value: 'alertas', label: 'Alertas', count: low.length + expiring.length },
          { value: 'categorias', label: 'Categorias' },
        ]}
      />

      {tab === 'produtos' && (
        <Card padded={false}>
          <div className="flex flex-col gap-3 border-b border-gray-100 p-4 md:flex-row md:items-center">
            <SearchInput value={search} onChange={setSearch} placeholder="Pesquisar por nome ou código..." className="md:max-w-xs md:flex-1" />
            <Select value={kind} onChange={(e) => setKind(e.target.value)} options={PRODUCT_KINDS} placeholder="Todos os tipos" wrapClassName="md:w-48" />
            <Select value={cat} onChange={(e) => setCat(e.target.value)} placeholder="Todas as categorias"
              options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))} wrapClassName="md:w-48" />
            <Checkbox label="Mostrar inativos" checked={showInactive} onChange={setShowInactive} />
            <div className="inline-flex rounded-lg border border-forest-100 p-0.5 md:ml-auto" role="group" aria-label="Modo de exibição">
              {([['lista', List, 'Lista'], ['galeria', LayoutGrid, 'Galeria']] as const).map(([k, Icon, lbl]) => (
                <button key={k} onClick={() => changeLayout(k)} aria-pressed={layout === k}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${layout === k ? 'bg-forest text-gold' : 'text-gray-600 hover:bg-forest-50'}`}>
                  <Icon className="h-3.5 w-3.5" />{lbl}
                </button>
              ))}
            </div>
          </div>
          {layout === 'galeria' ? (
            <Gallery products={filtered} loading={products.loading}
              onPhoto={setViewPhoto} onMove={setMoving} onShowcase={setShowcase} onFeatured={reload} onEdit={(p) => { setEditing(p); setFormOpen(true); }} />
          ) : (
          <DataTable
            rows={filtered}
            loading={products.loading}
            error={products.error}
            rowKey={(p) => p.id}
            empty={all.length === 0 ? 'Nenhum produto cadastrado ainda. Clique em "Novo produto" para começar.' : 'Nenhum produto corresponde aos filtros.'}
            rowClassName={(p) => (p.active ? '' : 'opacity-50')}
            columns={[
              {
                key: 'name', header: 'Produto',
                render: (p) => (
                  <div className="flex min-w-[200px] items-center gap-3">
                    <ProductThumb path={p.image_path} name={p.name} onClick={p.image_path ? () => setViewPhoto(p) : undefined} />
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900">{p.name}</p>
                      <p className="text-xs text-gray-500">{p.product_categories?.name ?? 'Sem categoria'}{p.storage_location ? ` · ${p.storage_location}` : ''}</p>
                    </div>
                  </div>
                ),
              },
              { key: 'kind', header: 'Tipo', hideOnMobile: true, render: (p) => <Badge tone="gold">{label(PRODUCT_KINDS, p.kind)}</Badge> },
              {
                key: 'qty', header: 'Saldo', align: 'right',
                render: (p) => {
                  const isLow = p.min_qty > 0 && p.current_qty <= p.min_qty;
                  return (
                    <span className={`whitespace-nowrap tabular-nums font-semibold ${p.current_qty < 0 ? 'text-red-700' : isLow ? 'text-red-600' : 'text-forest'}`}>
                      {num(p.current_qty)} {p.unit}
                      {isLow && <AlertTriangle className="ml-1 inline h-3.5 w-3.5" />}
                      <SplitLine p={p} />
                    </span>
                  );
                },
              },
              { key: 'min', header: 'Mínimo', align: 'right', hideOnMobile: true, render: (p) => <span className="tabular-nums text-gray-600">{num(p.min_qty)}</span> },
              { key: 'price', header: 'Preço de venda', align: 'right', render: (p) => <span className="tabular-nums font-semibold text-forest">{p.sale_price !== null ? brl(p.sale_price) : '—'}</span> },
              { key: 'cost', header: 'Custo médio', align: 'right', hideOnMobile: true, render: (p) => <span className="tabular-nums">{brl(p.avg_cost)}</span> },
              { key: 'value', header: 'Valor total', align: 'right', hideOnMobile: true, render: (p) => <span className="tabular-nums">{brl(Math.max(0, p.current_qty) * p.avg_cost)}</span> },
              {
                key: 'exp', header: 'Validade', hideOnMobile: true,
                render: (p) => {
                  if (!p.expiry_date) return <span className="text-gray-400">—</span>;
                  const d = daysUntil(p.expiry_date);
                  return <Badge tone={d < 0 ? 'red' : d <= 7 ? 'amber' : 'neutral'}>{fmtDate(p.expiry_date)}</Badge>;
                },
              },
              {
                key: 'act', header: '', align: 'right',
                render: (p) => (
                  <div className="flex justify-end gap-1">
                    <Button size="sm" variant="subtle" icon={<ArrowLeftRight className="h-3.5 w-3.5" />} onClick={() => setMoving(p)} disabled={!p.active}>
                      <span className="hidden sm:inline">Movimentar</span>
                    </Button>
                    {isSellable(p) && <Button size="icon" variant="ghost" title="Vitrine" onClick={() => setShowcase(p)} disabled={!p.active}><Store className="h-4 w-4" /></Button>}
                    <FeatureButton p={p} onDone={reload} />
                    <Button size="icon" variant="ghost" title="Histórico" onClick={() => setHistory(p)}><History className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" title="Editar" onClick={() => { setEditing(p); setFormOpen(true); }}><Pencil className="h-4 w-4" /></Button>
                  </div>
                ),
              },
            ]}
          />
          )}
        </Card>
      )}

      {tab === 'movimentacoes' && <MovementsTab />}
      {tab === 'inventario' && <InventoryTab products={active} onApplied={reload} />}
      {tab === 'categorias' && <CategoriesTab categories={categories} />}

      {tab === 'alertas' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card title="Estoque abaixo do mínimo" subtitle="Itens que precisam de reposição">
            {low.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">Nenhum item abaixo do mínimo. 👍</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {low.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-gray-500">Mínimo: {num(p.min_qty)} {p.unit}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums font-semibold text-red-600">{num(p.current_qty)} {p.unit}</span>
                      <Button size="sm" variant="subtle" onClick={() => setMoving(p)}>Entrada</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Validade próxima ou vencida" subtitle="Itens com validade em até 7 dias">
            {expiring.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">Nenhum item com validade próxima.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {expiring
                  .sort((a, b) => (a.expiry_date! < b.expiry_date! ? -1 : 1))
                  .map((p) => {
                    const d = daysUntil(p.expiry_date!);
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                        <div>
                          <p className="font-medium">{p.name}</p>
                          <p className="text-xs text-gray-500">Saldo: {num(p.current_qty)} {p.unit}</p>
                        </div>
                        <Badge tone={d < 0 ? 'red' : 'amber'}>
                          {d < 0 ? `Vencido há ${-d} dia(s)` : d === 0 ? 'Vence hoje' : `Vence em ${d} dia(s)`} · {fmtDate(p.expiry_date)}
                        </Badge>
                      </li>
                    );
                  })}
              </ul>
            )}
          </Card>
        </div>
      )}

      <ProductForm
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={reload}
        product={editing}
        categories={categories.data ?? []}
        suppliers={suppliers.data ?? []}
      />
      <StockMoveModal product={moving} onClose={() => setMoving(null)} onDone={reload} />
      <ShowcaseModal product={showcase} onClose={() => setShowcase(null)} onDone={reload} />
      <HistoryModal product={history} onClose={() => setHistory(null)} />
      <Modal open={!!viewPhoto} onClose={() => setViewPhoto(null)} title={viewPhoto?.name ?? ''} subtitle={viewPhoto ? `${label(PRODUCT_KINDS, viewPhoto.kind)} · saldo ${num(viewPhoto.current_qty)} ${viewPhoto.unit}` : ''} size="md">
        {viewPhoto?.image_path && <img src={productPhotoUrl(viewPhoto.image_path)!} alt={viewPhoto.name} className="mx-auto max-h-[65vh] w-full rounded-xl object-contain" />}
      </Modal>
      {all.length === 0 && !products.loading && tab === 'produtos' && (
        <p className="mt-4 flex items-center gap-2 text-xs text-gray-500">
          <Package className="h-4 w-4" /> Dica: cadastre primeiro os ingredientes e embalagens, depois os produtos acabados.
        </p>
      )}
    </div>
  );
}
