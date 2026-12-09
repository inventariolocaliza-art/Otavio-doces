-- Projetos Supabase novos não dão mais acesso automático às tabelas/funções criadas pelas migrações.
-- O sistema foi escrito contando com o padrão antigo: o usuário logado (authenticated) acessa as tabelas
-- e quem decide o que ele vê é o RLS (ativo em todas as tabelas, ver 0002). Aqui restauramos esse padrão.
-- O anônimo (anon) continua sem acesso a tabelas: só chama as funções públicas liberadas em 0007/0008.

grant usage on schema public to authenticated;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- funções internas: só rodam por dentro de outras funções (mantém o que 0003/0007 definiram)
revoke execute on function public.fn_stock_move(uuid, numeric, text, numeric, text, uuid, text, boolean, boolean) from authenticated;
revoke execute on function public.fn_category_id(text, text, boolean) from authenticated;
revoke execute on function public.fn_log(text, uuid, text, jsonb) from authenticated;
revoke execute on function public.fn_sys_on() from authenticated;

-- próximas migrações seguem o mesmo padrão
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;
