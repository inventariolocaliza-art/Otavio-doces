# Arquitetura e padrões de desenvolvimento

## Princípios
Separação de responsabilidades, baixo acoplamento, alta coesão, componentização, reutilização, manutenção, escalabilidade e segurança.

## Frontend
Stack preferencial: React, Vite, TypeScript e Tailwind CSS.
- Organizar componentes por responsabilidade e domínio.
- Separar páginas, componentes, hooks, serviços, tipos e utilitários quando fizer sentido.
- Centralizar chamadas de API em serviços.
- Implementar estados de carregamento, erro e sucesso.
- Validar formulários e desenvolver interfaces responsivas.
- Evitar regras de negócio complexas dentro de componentes visuais.

## Backend
Stack preferencial: Node.js, TypeScript e REST APIs.
- Separar rotas, controladores, serviços e acesso a dados quando adequado.
- Validar entradas e permissões.
- Padronizar tratamento de erros.
- Proteger endpoints e documentar integrações.

## Organização
Exemplo adaptável:
`src/components/`, `src/pages/`, `src/hooks/`, `src/services/`, `src/contexts/`, `src/types/`, `src/utils/`, `src/assets/`, `src/styles/`.
Não force essa estrutura se o projeto já tiver uma convenção coerente.

## Código
- Usar TypeScript sempre que possível.
- Definir tipos e interfaces adequados.
- Evitar `any` desnecessário.
- Usar nomes claros, funções objetivas e comentários para decisões complexas.
- Evitar duplicação, código morto e dependências sem necessidade.

## Sistemas existentes
Antes de modificar: analisar estrutura, dependências, fluxos e impactos; preservar comportamentos; alterar de forma controlada; testar fluxos afetados. Não reescrever módulos inteiros sem necessidade.

## Entrega
Informar resumo, arquivos modificados, justificativa, impactos, testes executados e pendências.
