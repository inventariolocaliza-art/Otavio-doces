-- =====================================================================
-- OTÁVIO GESTÃO — 0006: Fotos dos produtos
-- =====================================================================

alter table public.products add column if not exists image_path text;

-- Bucket de fotos: leitura pública (miniaturas rápidas, não são dados sensíveis);
-- envio/alteração/remoção apenas para quem tem o módulo Estoque.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produtos', 'produtos', true, 3145728, array['image/webp','image/jpeg','image/png'])
on conflict (id) do nothing;

create policy "produtos_fotos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'produtos' and public.has_module('estoque'));
create policy "produtos_fotos_update" on storage.objects for update to authenticated
  using (bucket_id = 'produtos' and public.has_module('estoque'));
create policy "produtos_fotos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'produtos' and public.has_module('estoque'));
