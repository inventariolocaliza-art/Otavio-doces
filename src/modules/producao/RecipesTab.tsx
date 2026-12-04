import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Pencil, Clock, ChefHat } from 'lucide-react';
import { supabase, must } from '@/lib/supabase';
import type { Product, Recipe, RecipeItem } from '@/lib/types';
import { brl, num, parseNum, pct, toInput } from '@/lib/format';
import { useFetch } from '@/hooks/useFetch';
import { useProductOptions } from '@/hooks/useLookups';
import { useUI } from '@/contexts/UIContext';
import { Badge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, NumberInput, Textarea } from '@/components/ui/Field';
import { Combobox, EmptyState, SearchInput, Spinner } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';

export interface RecipeCost { recipe_id: string; total_cost: number; unit_cost: number; ingredients: number }

export function useRecipes() {
  return useFetch(async () => {
    const [r, c] = await Promise.all([
      supabase.from('recipes').select('*, products(name, unit, sale_price)').order('name'),
      supabase.from('v_recipe_costs').select('recipe_id, total_cost, unit_cost, ingredients'),
    ]);
    const recipes = must(r) as (Recipe & { products: { name: string; unit: string; sale_price: number | null } })[];
    const costs = new Map((must(c) as RecipeCost[]).map((x) => [x.recipe_id, x]));
    return recipes.map((x) => ({ ...x, cost: costs.get(x.id) }));
  }, []);
}

export function RecipesTab({ products, onProductsChanged }: { products: Product[]; onProductsChanged: () => void }) {
  const recipes = useRecipes();
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<Recipe | null>(null);
  const [open, setOpen] = useState(false);
  const rows = (recipes.data ?? []).filter((r) => !search || r.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput value={search} onChange={setSearch} placeholder="Pesquisar receita..." className="sm:max-w-xs sm:flex-1" />
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => { setEdit(null); setOpen(true); }}>Nova ficha técnica</Button>
      </div>
      {recipes.loading ? <Spinner /> : rows.length === 0 ? (
        <EmptyState icon={<ChefHat className="h-10 w-10" />} title="Nenhuma ficha técnica" description="Cadastre receitas com ingredientes e rendimento para calcular custos e baixar o estoque automaticamente na produção." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const unitCost = r.cost?.unit_cost ?? 0;
            const price = r.products?.sale_price ?? null;
            const margin = price && price > 0 ? ((price - unitCost) / price) * 100 : null;
            return (
              <div key={r.id} className={`glass p-5 ${r.active ? '' : 'opacity-60'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-serif text-lg font-semibold text-forest">{r.name}</h3>
                    <p className="text-xs text-gray-500">Produz: {r.products?.name} · rende {num(r.yield_qty)} {r.products?.unit}</p>
                  </div>
                  <Button size="icon" variant="ghost" onClick={() => { setEdit(r); setOpen(true); }} title="Editar"><Pencil className="h-4 w-4" /></Button>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-white/60 p-2"><p className="text-[10px] uppercase text-gray-500">Custo total</p><p className="text-sm font-semibold tabular-nums">{brl(r.cost?.total_cost)}</p></div>
                  <div className="rounded-xl bg-white/60 p-2"><p className="text-[10px] uppercase text-gray-500">Custo/unid.</p><p className="text-sm font-semibold tabular-nums">{brl(unitCost)}</p></div>
                  <div className="rounded-xl bg-white/60 p-2"><p className="text-[10px] uppercase text-gray-500">Margem</p><p className={`text-sm font-semibold ${margin !== null && margin < 0 ? 'text-red-600' : 'text-emerald-700'}`}>{pct(margin)}</p></div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-xs text-gray-500">
                  <Badge tone="gold">{r.cost?.ingredients ?? 0} ingrediente(s)</Badge>
                  {r.prep_time_minutes ? <Badge><Clock className="h-3 w-3" /> {r.prep_time_minutes} min</Badge> : null}
                  {r.responsible && <Badge>{r.responsible}</Badge>}
                  {price ? <Badge tone="green">Venda {brl(price)}</Badge> : <Badge tone="amber">sem preço de venda</Badge>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <RecipeForm open={open} recipe={edit} onClose={() => setOpen(false)} products={products}
        onSaved={() => { recipes.reload(); onProductsChanged(); }} />
    </div>
  );
}

interface Row { key: string; ingredient_id: string; quantity: string }

function RecipeForm({ open, recipe, onClose, onSaved, products }: {
  open: boolean; recipe: Recipe | null; onClose: () => void; onSaved: () => void; products: Product[];
}) {
  const { toast } = useUI();
  const [f, setF] = useState({ name: '', product_id: '', yield_qty: '', prep_time_minutes: '', responsible: '', instructions: '', active: true });
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const finishedOptions = useProductOptions(products, ['produto_acabado']);
  const ingredientOptions = useProductOptions(products, ['ingrediente', 'embalagem', 'mercadoria', 'produto_acabado']);

  useEffect(() => {
    if (!open) return;
    setErrors([]);
    if (recipe) {
      setF({
        name: recipe.name, product_id: recipe.product_id, yield_qty: toInput(recipe.yield_qty), prep_time_minutes: recipe.prep_time_minutes?.toString() ?? '',
        responsible: recipe.responsible ?? '', instructions: recipe.instructions ?? '', active: recipe.active,
      });
      supabase.from('recipe_items').select('*').eq('recipe_id', recipe.id).then(({ data }) => {
        setRows(((data ?? []) as RecipeItem[]).map((i) => ({ key: i.id, ingredient_id: i.ingredient_id, quantity: toInput(i.quantity, 4) })));
      });
    } else {
      setF({ name: '', product_id: '', yield_qty: '', prep_time_minutes: '', responsible: '', instructions: '', active: true });
      setRows([{ key: crypto.randomUUID(), ingredient_id: '', quantity: '' }]);
    }
  }, [open, recipe]);

  const yieldQty = parseNum(f.yield_qty);
  const total = useMemo(() => rows.reduce((s, r) => {
    const p = products.find((x) => x.id === r.ingredient_id);
    const q = parseNum(r.quantity);
    return s + (p && !Number.isNaN(q) ? q * p.avg_cost : 0);
  }, 0), [rows, products]);
  const finished = products.find((p) => p.id === f.product_id);
  const unitCost = yieldQty > 0 ? total / yieldQty : 0;

  async function save() {
    const e: string[] = [];
    if (f.name.trim().length < 2) e.push('Informe o nome da receita.');
    if (!f.product_id) e.push('Selecione o produto acabado gerado pela receita.');
    if (Number.isNaN(yieldQty) || yieldQty <= 0) e.push('Informe o rendimento.');
    const items = rows.filter((r) => r.ingredient_id || r.quantity);
    if (!items.length) e.push('Adicione ao menos um ingrediente.');
    items.forEach((r, i) => {
      if (!r.ingredient_id) e.push(`Ingrediente ${i + 1}: selecione o item.`);
      const q = parseNum(r.quantity);
      if (Number.isNaN(q) || q <= 0) e.push(`Ingrediente ${i + 1}: quantidade inválida.`);
      if (r.ingredient_id === f.product_id) e.push('O produto gerado não pode ser ingrediente da própria receita.');
    });
    const ids = items.map((r) => r.ingredient_id);
    if (new Set(ids).size !== ids.length) e.push('Há ingredientes repetidos: some as quantidades em uma única linha.');
    const prep = f.prep_time_minutes === '' ? null : Number(f.prep_time_minutes);
    if (prep !== null && (!Number.isInteger(prep) || prep < 0)) e.push('Tempo de preparo inválido (minutos).');
    setErrors(e);
    if (e.length) return;

    setBusy(true);
    try {
      const payload = {
        name: f.name.trim(), product_id: f.product_id, yield_qty: yieldQty, prep_time_minutes: prep,
        responsible: f.responsible.trim() || null, instructions: f.instructions.trim() || null, active: f.active,
      };
      let id = recipe?.id;
      if (id) {
        must(await supabase.from('recipes').update(payload).eq('id', id).select().single());
        must(await supabase.from('recipe_items').delete().eq('recipe_id', id).select());
      } else {
        id = (must(await supabase.from('recipes').insert(payload).select().single()) as Recipe).id;
      }
      must(await supabase.from('recipe_items').insert(items.map((r) => ({ recipe_id: id, ingredient_id: r.ingredient_id, quantity: parseNum(r.quantity) }))).select());
      toast.success('Ficha técnica salva.');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={recipe ? 'Editar ficha técnica' : 'Nova ficha técnica'} size="xl"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Nome da receita *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
            <Combobox label="Produto acabado gerado *" value={f.product_id} onChange={(v) => setF({ ...f, product_id: v })} options={finishedOptions}
              placeholder={finishedOptions.length ? 'Selecione...' : 'Cadastre o produto acabado no Estoque'} />
            <NumberInput label="Rendimento *" value={f.yield_qty} onChange={(e) => setF({ ...f, yield_qty: e.target.value })} suffix={finished?.unit} hint="Quantidade produzida por receita." />
            <Input label="Tempo estimado (minutos)" inputMode="numeric" value={f.prep_time_minutes} onChange={(e) => setF({ ...f, prep_time_minutes: e.target.value.replace(/\D/g, '') })} />
            <Input label="Responsável" value={f.responsible} onChange={(e) => setF({ ...f, responsible: e.target.value })} />
            {recipe && <div className="flex items-end pb-2"><Checkbox label="Receita ativa" checked={f.active} onChange={(v) => setF({ ...f, active: v })} /></div>}
          </div>
          <div className="rounded-xl border border-gray-200">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2.5">
              <span className="text-sm font-medium text-forest">Ingredientes e embalagens (por receita)</span>
              <Button size="sm" variant="subtle" icon={<Plus className="h-4 w-4" />} onClick={() => setRows([...rows, { key: crypto.randomUUID(), ingredient_id: '', quantity: '' }])}>Adicionar</Button>
            </div>
            <div className="divide-y divide-gray-100">
              {rows.map((r) => {
                const p = products.find((x) => x.id === r.ingredient_id);
                const q = parseNum(r.quantity);
                return (
                  <div key={r.key} className="grid gap-3 p-3 sm:grid-cols-[1fr_140px_100px_40px] sm:items-end">
                    <Combobox value={r.ingredient_id} onChange={(v) => setRows(rows.map((x) => (x.key === r.key ? { ...x, ingredient_id: v } : x)))} options={ingredientOptions} placeholder="Ingrediente" />
                    <NumberInput value={r.quantity} onChange={(e) => setRows(rows.map((x) => (x.key === r.key ? { ...x, quantity: e.target.value } : x)))} suffix={p?.unit} placeholder="Qtd." />
                    <span className="text-right text-sm tabular-nums text-gray-700 sm:pb-2.5">{brl(p && !Number.isNaN(q) ? q * p.avg_cost : 0)}</span>
                    <Button size="icon" variant="ghost" onClick={() => setRows(rows.filter((x) => x.key !== r.key))} title="Remover"><Trash2 className="h-4 w-4 text-red-500" /></Button>
                  </div>
                );
              })}
            </div>
            <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500">Informe a quantidade na unidade de estoque do ingrediente (ex.: 0,395 kg de leite condensado).</p>
          </div>
          <Textarea label="Modo de preparo / observações" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} rows={4} />
          {errors.length > 0 && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"><ul className="list-disc pl-5">{errors.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        </div>
        <div className="h-fit space-y-3 rounded-2xl bg-forest p-5 text-white">
          <p className="font-caps text-[10px] tracking-[0.3em] text-gold/80">CUSTO DA RECEITA</p>
          <div><p className="text-xs text-white/60">Custo total</p><p className="font-serif text-2xl text-gold">{brl(total)}</p></div>
          <div><p className="text-xs text-white/60">Custo por {finished?.unit ?? 'unidade'}</p><p className="font-serif text-2xl text-gold">{brl(unitCost)}</p></div>
          {finished?.sale_price ? (
            <div>
              <p className="text-xs text-white/60">Preço de venda / margem</p>
              <p className="text-lg">{brl(finished.sale_price)} · <span className="text-gold">{pct(((finished.sale_price - unitCost) / finished.sale_price) * 100)}</span></p>
            </div>
          ) : null}
          <p className="text-xs text-white/50">Calculado com o custo médio atual dos ingredientes.</p>
        </div>
      </div>
    </Modal>
  );
}
