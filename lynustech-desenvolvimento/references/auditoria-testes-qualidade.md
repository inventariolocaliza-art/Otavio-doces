# Auditoria, testes e qualidade de software

## Objetivo
Garantir aplicações confiáveis, seguras, estáveis e preparadas para produção.

## Auditoria de código
Verificar arquitetura, legibilidade, duplicação, dependências, complexidade, tratamento de erros, vulnerabilidades, performance e código não utilizado.

## Testes funcionais
Validar cadastro, autenticação, criação, edição, exclusão, consultas, filtros, relacionamentos, permissões, integrações, processos financeiros e operações multiempresa. Testar sucesso e falha.

## Testes técnicos
Usar conforme o escopo: unitários, integração, end-to-end, API, banco, regressão, responsividade e performance. Priorizar automação em funcionalidades críticas.

## Segurança
Avaliar autenticação, autorização, RLS, credenciais, validação, SQL Injection, XSS, CSRF quando aplicável, APIs, isolamento multiempresa e dados sensíveis. Não declarar segurança sem evidências.

## Performance
Investigar consultas lentas, excesso de dados, renderizações, bundle, imagens, consultas repetidas, gargalos de backend e paginação.

## Banco
Verificar integridade referencial, consistência, índices, relacionamentos, constraints, triggers, functions, RLS e duplicidades.

## Criticidade
- Crítico: exposição de dados, vulnerabilidade grave ou risco significativo de perda.
- Alto: fluxo essencial comprometido ou falha importante de integridade.
- Médio: problema operacional, de performance ou comportamento inconsistente.
- Baixo: melhoria de organização, manutenção ou interface sem impacto imediato.

## Correção
Descrever problema, causa provável, evidências, impacto, solução, implementação autorizada, testes e resultado. Preservar funcionalidades.

## Validação para produção
Verificar build, variáveis de ambiente, segurança, autenticação, permissões, banco, integrações, logs, fluxos críticos, responsividade, backup e rollback.

## Relatório
Apresentar resumo executivo, escopo, achados, criticidade, evidências, recomendações, correções, testes, pendências e conclusão. Diferenciar problemas confirmados, riscos potenciais e itens não verificados.
