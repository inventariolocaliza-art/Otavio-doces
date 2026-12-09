-- =====================================================================
-- OTÁVIO GESTÃO — 0010: Descrição do produto (do que é feito), exibida no cardápio público
-- =====================================================================

alter table public.products add column if not exists description text;

-- o tipo de retorno muda: precisa recriar
drop function if exists public.public_menu();
create function public.public_menu()
returns table (
  id uuid, name text, category text, unit text, sale_price numeric, image_path text,
  showcase_qty numeric, stock_qty numeric, updated_at timestamptz, description text
) language sql stable security definer set search_path = public as $$
  select p.id, p.name, c.name, p.unit, p.sale_price, p.image_path,
         p.showcase_qty,
         greatest(greatest(p.current_qty, 0) - p.showcase_qty, 0),
         p.updated_at, p.description
    from products p
    left join product_categories c on c.id = p.category_id
   where p.active and p.kind in ('produto_acabado', 'mercadoria')
   order by c.name nulls last, p.name
$$;
revoke execute on function public.public_menu() from public;
grant execute on function public.public_menu() to anon, authenticated;
