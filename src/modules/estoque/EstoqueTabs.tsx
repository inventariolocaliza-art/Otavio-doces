import { useMemo, useState } from 'react';
import { ClipboardCheck, Plus, Pencil, Trash2 } from 'lucide-react';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Category, Product, StockMovement } from '@/lib/types';
import { MOVEMENT_TYPES, PRODUCT_KINDS } from '@/lib/constants';
import { brl, fmtDateTime, num, parseNum, tsRange } from '@/lib/format';
import { periodRange } from '@/lib/periods';
import { useFetch } from '@/hooks/useFetch';
import { useUI } from '@/contexts/UIContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { PeriodFilter, SearchInput } from '@/components/ui/Misc';
import { Input, Select } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';

// ---------------------------------------------------------------------------
export function MovementsTab() {
  const [period, setPeriod] = useState(periodRange('mes'));
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const { data, loading, error } = useFetch(async () => {
    const { from, to } = tsRange(period.start, period.end);
    let q = supabase.from('stock_movements').select('*, products(name, unit)').gte('created_at', from).lt('created_at', to)
      .order('created_at', { ascending: false }).limit(2000);
    if (type) q = q.eq('movement_type', type);
    return must(await q) as StockMovement[];
  }, [period.start, period.end, type]);

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (data ?? []).filter((m) => !s || (m.products?.name ?? '').toLowerCase().includes(s));
  }, [data, search]);

  return (
    <Card padded={false}>
      <div className="flex flex-col gap-3 border-b border-gray-100 p-4 lg:flex-row lg:items-center lg:justify-between">
        <PeriodFilter value={period} onChange={setPeriod} />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select value={type} onChange={(e) => setType(e.target.value)} placeholder="Todos os tipos"
            options={Object.entries(MOVEMENT_TYPES).map(([value, label]) => ({ value, label }))} wrapClassName="sm:w-52" />
          <SearchInput value={search} onChange={setSearch} placeholder="Produto..." className="sm:w-56" />
        </div>
      </div>
      <DataTable
        rows={rows}
        loading={loading}
        error={error}
        rowKey={(r) => r.id}
        empty="Nenhuma movimentação no período."
        columns={[
          { key: 'd', header: 'Data', render: (r) => <span className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at)}</span> },
          { key: 'p', header: 'Produto', render: (r) => <span className="font-medium">{r.products?.name}</span> },
          { key: 't', header: 'Tipo', render: (r) => <span className="text-xs">{MOVEMENT_TYPES[r.movement_type] ?? r.movement_type}</span> },
          {
            key: 'q', header: 'Qtd.', align: 'right',
            render: (r) => <span className={`whitespace-nowrap tabular-nums font-medium ${r.quantity > 0 ? 'text-emerald-700' : 'text-red-600'}`}>{r.quantity > 0 ? '+' : ''}{num(r.quantity)} {r.products?.unit}</span>,
          },
          { key: 'v', header: 'Valor', align: 'right', hideOnMobile: true, render: (r) => <span className="tabular-nums">{brl(Math.abs(r.quantity) * r.unit_cost)}</span> },
          { key: 'b', header: 'Saldo após', align: 'right', hideOnMobile: true, render: (r) => <span className="tabular-nums">{num(r.balance_after)}</span> },
          { key: 'n', header: 'Observação', hideOnMobile: true, render: (r) => <span className="text-xs text-gray-600">{r.notes ?? '—'}</span> },
        ]}
      />
    </Card>
  );
}

// ---------------------------------------------------------------------------
export function InventoryTab({ products, onApplied }: { products: Product[]; onApplied: () => void }) {
  const { toast, confirm } = useUI();
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const history = useFetch(async () => must(await supabase.from('inventory_counts').select('*').order('counted_at', { ascending: false }).limit(20)) as
    { id: string; counted_at: string; notes: string | null; items: number }[], []);

  const list = products.filter((p) => (!kind || p.kind === kind) && (!search || p.name.toLowerCase().includes(search.toLowerCase())));
  const diffs = products
    .filter((p) => counts[p.id] !== undefined && counts[p.id] !== '')
    .map((p) => ({ p, counted: parseNum(counts[p.id]) }))
    .filter((x) => !Number.isNaN(x.counted) && x.counted !== Number(x.p.current_qty));
  const invalid = Object.values(counts).some((v) => v !== '' && (Number.isNaN(parseNum(v)) || parseNum(v) < 0));
  const impact = diffs.reduce((s, d) => s + (d.counted - d.p.current_qty) * d.p.avg_cost, 0);

  async function apply() {
    if (invalid) return toast.warning('Há contagens inválidas. Use apenas números positivos.');
    if (diffs.length === 0) return toast.info('Nenhuma diferença entre a contagem e o sistema.');
    const ok = await confirm({
      title: 'Aplicar inventário físico',
      message: (
        <div className="space-y-2">
          <p>{diffs.length} item(ns) terão o saldo ajustado para a quantidade contada.</p>
          <p>Impacto no valor do estoque: <strong className={impact < 0 ? 'text-red-600' : 'text-emerald-700'}>{brl(impact)}</strong></p>
          <p className="text-xs text-gray-500">Cada ajuste fica registrado no histórico de movimentações.</p>
        </div>
      ),
      confirmLabel: 'Aplicar inventário',
    });
    if (ok === null) return;
    setBusy(true);
    try {
      await rpc('inventory_apply', {
        p_items: diffs.map((d) => ({ product_id: d.p.id, counted_qty: d.counted })),
        p_notes: notes.trim() || null,
      });
      toast.success('Inventário aplicado com sucesso.');
      setCounts({});
      setNotes('');
      onApplied();
      history.reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
      <Card
        padded={false}
        title="Contagem física"
        subtitle="Informe a quantidade contada. Deixe em branco os itens não contados."
        actions={<Button icon={<ClipboardCheck className="h-4 w-4" />} onClick={apply} loading={busy} disabled={diffs.length === 0}>Aplicar ({diffs.length})</Button>}
      >
        <div className="flex flex-col gap-2 border-b border-gray-100 p-4 sm:flex-row">
          <SearchInput value={search} onChange={setSearch} className="sm:max-w-xs sm:flex-1" />
          <Select value={kind} onChange={(e) => setKind(e.target.value)} options={PRODUCT_KINDS} placeholder="Todos os tipos" wrapClassName="sm:w-48" />
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Observação do inventário (opcional)" wrapClassName="sm:flex-1" />
        </div>
        <DataTable
          rows={list}
          rowKey={(p) => p.id}
          pageSize={50}
          columns={[
            { key: 'n', header: 'Produto', render: (p) => <span className="font-medium">{p.name}</span> },
            { key: 's', header: 'Sistema', align: 'right', render: (p) => <span className="tabular-nums">{num(p.current_qty)} {p.unit}</span> },
            {
              key: 'c', header: 'Contado', align: 'right',
              render: (p) => (
                <input
                  inputMode="decimal"
                  value={counts[p.id] ?? ''}
                  onChange={(e) => setCounts((c) => ({ ...c, [p.id]: e.target.value }))}
                  className="h-9 w-24 rounded-md border border-gray-300 px-2 text-right text-sm focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/50"
                  placeholder="—"
                  aria-label={`Contagem de ${p.name}`}
                />
              ),
            },
            {
              key: 'd', header: 'Diferença', align: 'right',
              render: (p) => {
                const v = counts[p.id];
                if (v === undefined || v === '') return <span className="text-gray-300">—</span>;
                const n = parseNum(v);
                if (Number.isNaN(n)) return <span className="text-xs text-red-600">inválido</span>;
                const d = n - p.current_qty;
                return <span className={`tabular-nums font-medium ${d === 0 ? 'text-gray-500' : d > 0 ? 'text-emerald-700' : 'text-red-600'}`}>{d > 0 ? '+' : ''}{num(d)}</span>;
              },
            },
          ]}
        />
      </Card>
      <Card title="Inventários anteriores">
        {history.data?.length ? (
          <ul className="divide-y divide-gray-100 text-sm">
            {history.data.map((h) => (
              <li key={h.id} className="py-2">
                <p className="font-medium">{fmtDateTime(h.counted_at)}</p>
                <p className="text-xs text-gray-500">{h.items} item(ns) ajustado(s){h.notes ? ` · ${h.notes}` : ''}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500">Nenhum inventário realizado.</p>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function CategoriesTab({ categories }: { categories: { data: Category[] | null; loading: boolean; reload: () => void } }) {
  const { toast, confirm } = useUI();
  const [edit, setEdit] = useState<Category | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);

  function openForm(c: Category | null) {
    setEdit(c);
    setName(c?.name ?? '');
    setDesc(c?.description ?? '');
    setOpen(true);
  }

  async function save() {
    if (name.trim().length < 2) return toast.warning('Informe o nome da categoria.');
    setBusy(true);
    const payload = { name: name.trim(), description: desc.trim() || null };
    const { error } = edit
      ? await supabase.from('product_categories').update(payload).eq('id', edit.id)
      : await supabase.from('product_categories').insert(payload);
    setBusy(false);
    if (error) return toast.error(error);
    toast.success('Categoria salva.');
    setOpen(false);
    categories.reload();
  }

  async function remove(c: Category) {
    const ok = await confirm({ title: 'Excluir categoria', message: `Excluir "${c.name}"? Os produtos desta categoria ficarão sem categoria.`, danger: true, confirmLabel: 'Excluir' });
    if (ok === null) return;
    const { error } = await supabase.from('product_categories').delete().eq('id', c.id);
    if (error) return toast.error(error);
    toast.success('Categoria excluída.');
    categories.reload();
  }

  return (
    <Card padded={false} title="Categorias de produtos" actions={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => openForm(null)}>Nova categoria</Button>}>
      <DataTable
        rows={categories.data}
        loading={categories.loading}
        rowKey={(c) => c.id}
        empty="Nenhuma categoria cadastrada. Exemplos: Chocolates, Laticínios, Brigadeiros, Bolos..."
        columns={[
          { key: 'n', header: 'Nome', render: (c) => <span className="font-medium">{c.name}</span> },
          { key: 'd', header: 'Descrição', render: (c) => <span className="text-gray-600">{c.description ?? '—'}</span> },
          {
            key: 'a', header: '', align: 'right',
            render: (c) => (
              <div className="flex justify-end gap-1">
                <Button size="icon" variant="ghost" onClick={() => openForm(c)} title="Editar"><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => remove(c)} title="Excluir"><Trash2 className="h-4 w-4 text-red-500" /></Button>
              </div>
            ),
          },
        ]}
      />
      <Modal open={open} onClose={() => setOpen(false)} title={edit ? 'Editar categoria' : 'Nova categoria'} size="sm"
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
        <div className="space-y-3">
          <Input label="Nome *" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <Input label="Descrição" value={desc} onChange={(e) => setDesc(e.target.value)} />
        </div>
      </Modal>
    </Card>
  );
}
