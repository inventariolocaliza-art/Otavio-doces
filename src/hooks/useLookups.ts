import { useMemo } from 'react';
import { supabase, must } from '@/lib/supabase';
import type { Category, FinancialCategory, Product, Supplier } from '@/lib/types';
import { PRODUCT_KINDS, label } from '@/lib/constants';
import { num, brl } from '@/lib/format';
import type { ComboOption } from '@/components/ui/Misc';
import { useFetch } from './useFetch';

export function useProducts(opts: { includeInactive?: boolean } = {}) {
  return useFetch(async () => {
    let q = supabase.from('products').select('*, product_categories(name), suppliers(name)').order('name');
    if (!opts.includeInactive) q = q.eq('active', true);
    return must(await q) as Product[];
  }, [opts.includeInactive]);
}

export function useSuppliers() {
  return useFetch(async () => must(await supabase.from('suppliers').select('*').order('name')) as Supplier[], []);
}

export function useCategories() {
  return useFetch(async () => must(await supabase.from('product_categories').select('*').order('name')) as Category[], []);
}

export function useFinancialCategories() {
  return useFetch(async () => must(await supabase.from('financial_categories').select('*').order('name')) as FinancialCategory[], []);
}

/** Opções para o seletor de produtos, com saldo e unidade. */
export function useProductOptions(products: Product[] | null, kinds?: Product['kind'][], showPrice = false): ComboOption[] {
  return useMemo(
    () =>
      (products ?? [])
        .filter((p) => !kinds || kinds.includes(p.kind))
        .map((p) => ({
          value: p.id,
          label: p.name,
          hint: `${label(PRODUCT_KINDS, p.kind)} · saldo ${num(p.current_qty)} ${p.unit}${showPrice && p.sale_price ? ' · ' + brl(p.sale_price) : ''}`,
          image: p.image_path,
        })),
    [products, kinds, showPrice],
  );
}
