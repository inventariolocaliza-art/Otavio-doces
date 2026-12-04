-- =====================================================================
-- OTÁVIO GESTÃO — 0005: Arquivos (Storage) e categorias financeiras
-- =====================================================================

-- Bucket privado para notas fiscais, comprovantes e anexos
insert into storage.buckets (id, name, public, file_size_limit)
values ('documentos', 'documentos', false, 10485760)
on conflict (id) do nothing;

-- Pastas: compras/, notas/, financeiro/, folha/
create or replace function public.can_access_doc_folder(p_folder text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_folder
    when 'compras'    then public.has_any_module('compras','notas')
    when 'notas'      then public.has_any_module('notas','compras')
    when 'financeiro' then public.has_module('financeiro')
    when 'folha'      then public.can_payroll()
    else public.is_owner()
  end
$$;

create policy "documentos_select" on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and public.can_access_doc_folder((storage.foldername(name))[1]));
create policy "documentos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and public.can_access_doc_folder((storage.foldername(name))[1]));
create policy "documentos_update" on storage.objects for update to authenticated
  using (bucket_id = 'documentos' and public.can_access_doc_folder((storage.foldername(name))[1]));
create policy "documentos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and public.is_owner());

-- Categorias financeiras padrão (estrutura do sistema, não são lançamentos)
insert into public.financial_categories (name, type, in_result, is_system) values
  ('Vendas',                          'receita', true,  true),
  ('Outras receitas',                 'receita', true,  false),
  ('Aporte de capital / Saldo inicial','receita', false, true),
  ('Compras de ingredientes',         'despesa', true,  true),
  ('Embalagens',                      'despesa', true,  true),
  ('Compras de mercadorias',          'despesa', true,  true),
  ('Funcionários',                    'despesa', true,  true),
  ('Aluguel',                         'despesa', true,  false),
  ('Energia',                         'despesa', true,  false),
  ('Água',                            'despesa', true,  false),
  ('Taxas',                           'despesa', true,  false),
  ('Despesas de feiras',              'despesa', true,  true),
  ('Manutenção',                      'despesa', true,  false),
  ('Devoluções de vendas',            'despesa', true,  true),
  ('Retirada do proprietário',        'despesa', false, false),
  ('Outras despesas',                 'despesa', true,  false)
on conflict do nothing;
