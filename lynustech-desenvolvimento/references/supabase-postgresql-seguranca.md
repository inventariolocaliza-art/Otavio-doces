# Supabase, PostgreSQL e segurança

## Modelagem
Usar estrutura relacional consistente, chaves primárias e estrangeiras, constraints, tipos adequados, índices justificados, relacionamentos claros e prevenção de duplicidade. Preservar integridade e planejar crescimento.

## Recursos Supabase
Usar conforme necessidade: Database, Auth, Row Level Security (RLS), Storage, Edge Functions, Database Functions, Realtime e migrations. Não adicionar serviços sem justificativa.

## RLS e autorização
- Avaliar RLS em tabelas expostas pela API.
- Criar políticas específicas para SELECT, INSERT, UPDATE e DELETE.
- Aplicar menor privilégio.
- Validar identidade, permissões e vínculo empresarial.
- Avaliar políticas de Storage e funções privilegiadas.
- Esconder botões ou páginas no frontend não substitui proteção no banco/backend.

## Multiempresa
- Identificar empresa e vínculos autorizados.
- Garantir que cada usuário acesse apenas empresas permitidas.
- Validar o contexto empresarial em consultas e operações.
- Não confiar exclusivamente em `company_id` enviado pelo frontend.
- Preservar integridade entre registros e empresas.
- Definir o isolamento conforme requisitos e arquitetura real.

## Credenciais
Nunca expor `service_role` ou segredos no frontend. Não versionar tokens e senhas. Usar variáveis de ambiente e gerenciamento seguro de secrets. Não incluir credenciais em logs ou mensagens.

## Performance
Avaliar índices, consultas SQL, EXPLAIN ANALYZE, paginação, N+1, volume de dados, conexões e cache quando aplicável. Evitar carregar grandes volumes sem necessidade.

## Migrations
Versionar migrations, revisar SQL, avaliar dependências, preservar dados, testar antes de produção e planejar recuperação. Não executar DROP, TRUNCATE ou exclusões em massa sem autorização explícita.

## Auditoria e continuidade
Quando aplicável, registrar operações críticas, monitorar falhas e acessos indevidos, auditar alterações financeiras, manter backups, testar restauração e definir contingência.

## Auditoria de banco
Inspecionar tabelas, relacionamentos, RLS, autenticação, autorização, isolamento multiempresa, funções, triggers, exposição de dados, consultas e índices. Não declarar o banco seguro sem verificações reais.
