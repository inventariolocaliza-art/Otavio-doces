import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { supabase, must } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { productPhotoUrl, removeProductPhoto, uploadProductPhoto } from '@/lib/productPhotos';
import type { Category, Product, Supplier } from '@/lib/types';
import { PRODUCT_KINDS, UNITS } from '@/lib/constants';
import { parseNum, toInput } from '@/lib/format';
import { useUI } from '@/contexts/UIContext';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, NumberInput, Select, Textarea } from '@/components/ui/Field';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: (p: Product) => void;
  product?: Product | null;
  categories: Category[];
  suppliers: Supplier[];
  defaultKind?: Product['kind'];
}

const empty = {
  name: '', kind: 'ingrediente', category_id: '', unit: 'kg', current_qty: '', min_qty: '', avg_cost: '', sale_price: '',
  supplier_id: '', expiry_date: '', storage_location: '', sku: '', ncm: '', description: '', active: true,
};

export function ProductForm({ open, onClose, onSaved, product, categories, suppliers, defaultKind }: Props) {
  const { toast } = useUI();
  const [f, setF] = useState({ ...empty });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const editing = !!product;

  useEffect(() => {
    if (!photo) { setPhotoPreview(null); return; }
    const u = URL.createObjectURL(photo);
    setPhotoPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);
  const shownPhoto = photoPreview ?? (!photoRemoved ? productPhotoUrl(product?.image_path) : null);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setPhoto(null);
    setPhotoRemoved(false);
    if (product) {
      setF({
        name: product.name, kind: product.kind, category_id: product.category_id ?? '', unit: product.unit,
        current_qty: toInput(product.current_qty), min_qty: toInput(product.min_qty), avg_cost: toInput(product.avg_cost, 4),
        sale_price: toInput(product.sale_price, 2), supplier_id: product.supplier_id ?? '', expiry_date: product.expiry_date ?? '',
        storage_location: product.storage_location ?? '', sku: product.sku ?? '', ncm: product.ncm ?? '', description: product.description ?? '', active: product.active,
      });
    } else {
      setF({ ...empty, kind: defaultKind ?? 'ingrediente', unit: defaultKind === 'produto_acabado' ? 'un' : 'kg' });
    }
  }, [open, product, defaultKind]);

  const set = (k: keyof typeof empty, v: string | boolean) => setF((s) => ({ ...s, [k]: v }));
  const sells = f.kind === 'produto_acabado' || f.kind === 'mercadoria';

  async function save() {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 2) e.name = 'Informe o nome do produto.';
    const qty = f.current_qty === '' ? 0 : parseNum(f.current_qty);
    const min = f.min_qty === '' ? 0 : parseNum(f.min_qty);
    const cost = f.avg_cost === '' ? 0 : parseNum(f.avg_cost);
    const price = f.sale_price === '' ? null : parseNum(f.sale_price);
    if (!editing && (Number.isNaN(qty) || qty < 0)) e.current_qty = 'Quantidade inválida.';
    if (Number.isNaN(min) || min < 0) e.min_qty = 'Valor inválido.';
    if (Number.isNaN(cost) || cost < 0) e.avg_cost = 'Custo inválido.';
    if (price !== null && (Number.isNaN(price) || price < 0)) e.sale_price = 'Preço inválido.';
    if (f.ncm && !/^\d{8}$/.test(f.ncm)) e.ncm = 'O NCM deve ter 8 dígitos.';
    setErrors(e);
    if (Object.keys(e).length) return;

    const payload: Record<string, unknown> = {
      name: f.name.trim(), kind: f.kind, category_id: f.category_id || null, unit: f.unit, min_qty: min, avg_cost: cost,
      sale_price: price, supplier_id: f.supplier_id || null, expiry_date: f.expiry_date || null,
      storage_location: f.storage_location.trim() || null, sku: f.sku.trim() || null, ncm: f.ncm || null, description: f.description.trim() || null, active: f.active,
    };
    if (!editing) payload.current_qty = qty;

    setSaving(true);
    try {
      const q = editing
        ? supabase.from('products').update(payload).eq('id', product!.id).select('*, product_categories(name), suppliers(name)').single()
        : supabase.from('products').insert(payload).select('*, product_categories(name), suppliers(name)').single();
      const { data, error } = await q;
      if (error) throw error;
      let saved = data as Product;
      const oldPath = product?.image_path ?? null;
      try {
        if (photo) {
          const path = await uploadProductPhoto(saved.id, photo);
          saved = must(await supabase.from('products').update({ image_path: path }).eq('id', saved.id)
            .select('*, product_categories(name), suppliers(name)').single()) as Product;
          if (oldPath) await removeProductPhoto(oldPath);
        } else if (photoRemoved && oldPath) {
          saved = must(await supabase.from('products').update({ image_path: null }).eq('id', saved.id)
            .select('*, product_categories(name), suppliers(name)').single()) as Product;
          await removeProductPhoto(oldPath);
        }
      } catch (photoErr) {
        toast.warning('Produto salvo, mas a foto não foi enviada: ' + friendlyError(photoErr));
      }
      toast.success(editing ? 'Produto atualizado.' : 'Produto cadastrado.');
      onSaved(saved);
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Editar produto' : 'Novo produto'}
      subtitle="Ingredientes, embalagens, produtos acabados e mercadorias"
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} loading={saving}>Salvar</Button>
        </>
      }
    >
      <div className="mb-5 flex items-center gap-4 rounded-2xl border border-dashed border-forest-200 bg-cream/60 p-3">
        <button type="button" onClick={() => photoInput.current?.click()}
          className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-forest-100 transition hover:ring-2 hover:ring-gold"
          aria-label="Escolher foto">
          {shownPhoto ? <img src={shownPhoto} alt="Foto do produto" className="h-full w-full object-cover" />
            : <ImagePlus className="h-8 w-8 text-gold-500" strokeWidth={1.5} />}
        </button>
        <div className="min-w-0 text-sm">
          <p className="font-medium text-forest">Foto do item</p>
          <p className="text-xs text-gray-500">JPG, PNG ou WebP. A imagem é reduzida automaticamente antes do envio.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" icon={<Camera className="h-3.5 w-3.5" />} onClick={() => photoInput.current?.click()}>
              {shownPhoto ? 'Trocar foto' : 'Adicionar foto'}
            </Button>
            {shownPhoto && (
              <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => { setPhoto(null); setPhotoRemoved(true); }}>Remover</Button>
            )}
          </div>
        </div>
        <input ref={photoInput} type="file" accept="image/*" className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) { setPhoto(f); setPhotoRemoved(false); } e.target.value = ''; }} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nome do produto *" value={f.name} onChange={(e) => set('name', e.target.value)} error={errors.name} wrapClassName="sm:col-span-2" autoFocus />
        <Select label="Tipo *" value={f.kind} onChange={(e) => set('kind', e.target.value)} options={PRODUCT_KINDS} />
        <Select label="Categoria" value={f.category_id} onChange={(e) => set('category_id', e.target.value)} placeholder="Sem categoria"
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
          hint={categories.length === 0 ? 'Cadastre categorias na aba "Categorias".' : undefined} />
        <Select label="Unidade de medida *" value={f.unit} onChange={(e) => set('unit', e.target.value)} options={UNITS} />
        {!editing ? (
          <NumberInput label="Quantidade atual (saldo inicial)" value={f.current_qty} onChange={(e) => set('current_qty', e.target.value)}
            error={errors.current_qty} suffix={f.unit} hint="Registrado como movimentação de saldo inicial." />
        ) : (
          <Input label="Quantidade atual" value={`${f.current_qty || '0'} ${f.unit}`} disabled hint="Altere pelo botão Movimentar (entrada, saída ou ajuste)." />
        )}
        <NumberInput label="Estoque mínimo" value={f.min_qty} onChange={(e) => set('min_qty', e.target.value)} error={errors.min_qty} suffix={f.unit} />
        <NumberInput label={editing ? 'Custo médio unitário (R$)' : 'Custo unitário (R$)'} value={f.avg_cost} onChange={(e) => set('avg_cost', e.target.value)}
          error={errors.avg_cost} hint={editing ? 'Recalculado automaticamente a cada compra/produção. Alterações ficam na auditoria.' : 'Por ' + f.unit} />
        {sells && <NumberInput label="Preço de venda (R$)" value={f.sale_price} onChange={(e) => set('sale_price', e.target.value)} error={errors.sale_price} />}
        <Select label="Fornecedor principal" value={f.supplier_id} onChange={(e) => set('supplier_id', e.target.value)} placeholder="Nenhum"
          options={suppliers.filter((s) => s.active || s.id === f.supplier_id).map((s) => ({ value: s.id, label: s.name }))} />
        <Input label="Data de validade" type="date" value={f.expiry_date} onChange={(e) => set('expiry_date', e.target.value)} />
        <Input label="Local de armazenamento" value={f.storage_location} onChange={(e) => set('storage_location', e.target.value)} placeholder="Ex.: Geladeira 1, Prateleira A" />
        <Input label="Código interno (SKU)" value={f.sku} onChange={(e) => set('sku', e.target.value)} />
        {sells && <Input label="NCM (para nota fiscal)" value={f.ncm} onChange={(e) => set('ncm', e.target.value.replace(/\D/g, '').slice(0, 8))} error={errors.ncm} placeholder="8 dígitos" />}
        {sells && <Textarea label="Descrição (do que é feito)" value={f.description} onChange={(e) => set('description', e.target.value)}
          wrapClassName="sm:col-span-2" rows={2} maxLength={300} placeholder="Ex.: Chocolate belga, leite condensado e granulado" hint="Aparece no cardápio online." />}
        {editing && (
          <div className="sm:col-span-2">
            <Checkbox label="Produto ativo" hint="Produtos inativos não aparecem nas vendas e compras, mas o histórico é mantido." checked={f.active} onChange={(v) => set('active', v)} />
          </div>
        )}
      </div>
    </Modal>
  );
}
