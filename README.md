# OTÁVIO GESTÃO

Sistema de gestão da **Otávio Augusto Doces**: estoque, compras, vendas, produção, desperdícios, feiras, financeiro, notas fiscais, funcionários e relatórios.

- **Frontend:** Vite + React + TypeScript + Tailwind CSS + Recharts
- **Backend:** Supabase (PostgreSQL, Auth, Storage, RLS, Edge Functions)

---

## 1. Colocar no ar (primeira vez)

### 1.1 Criar o projeto no Supabase
1. Crie uma conta em https://supabase.com e um novo projeto (região: São Paulo).
2. Em **SQL Editor**, execute **em ordem** o conteúdo de cada arquivo:
   1. `supabase/migrations/0001_schema.sql`
   2. `supabase/migrations/0002_security.sql`
   3. `supabase/migrations/0003_business.sql`
   4. `supabase/migrations/0004_reports.sql`
   5. `supabase/migrations/0005_storage_seed.sql`
   6. `supabase/migrations/0006_product_photos.sql` (fotos dos produtos)
   7. `supabase/migrations/0007_vitrine.sql` (vitrine + cardápio público)
3. Em **Authentication → Providers → Email**, mantenha o login por e-mail ativo.
   (Se quiser dispensar a confirmação por e-mail, desative *Confirm email*.)
4. Em **Authentication → URL Configuration**, informe a URL onde o sistema ficará publicado (ex.: `https://gestao.seudominio.com.br`).

> Alternativa com a CLI: `npx supabase link --project-ref SEU_REF` e `npx supabase db push`.

### 1.2 Configurar o frontend
```bash
cp .env.example .env      # preencha com Project URL e anon key (Settings → API)
npm install
npm run dev               # http://localhost:5173
```

### 1.3 Primeiro acesso
- O **primeiro cadastro** feito na tela de login vira automaticamente o **PROPRIETÁRIO** (acesso total).
- Os demais usuários se cadastram na mesma tela e ficam **aguardando liberação**. O proprietário libera em
  **Configurações → Usuários e permissões**, escolhendo módulo por módulo.

### 1.4 Publicar
`npm run build` gera a pasta `dist/` — publique em Vercel, Netlify, Cloudflare Pages ou similar
(configure as mesmas variáveis `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` e o redirecionamento SPA para `index.html`).

---

## 2. Ordem recomendada de cadastro
1. **Estoque → Categorias** e **Compras → Fornecedores**
2. **Estoque → Novo produto**: ingredientes e embalagens (com saldo inicial e custo), depois os produtos acabados (com preço de venda)
3. **Produção → Fichas técnicas**: ingredientes por receita e rendimento
4. **Financeiro**: lance o saldo inicial do caixa como receita na categoria *Aporte de capital / Saldo inicial*
5. A partir daí: compras, produção diária, vendas, feiras e despesas.

---

## 3. Como o sistema evita erros e duplicidades
| Regra | Como é garantida |
|---|---|
| Estoque só muda com histórico | O saldo é bloqueado no banco; só funções de movimentação alteram e todas gravam `stock_movements` |
| Estoque negativo | Bloqueado. Só passa com autorização expressa de quem tem permissão (fica na auditoria) |
| Compra → estoque + financeiro | `purchase_confirm` faz as duas coisas numa única transação; confirmar duas vezes é impossível |
| Venda → estoque + receita | `sale_create` (atômica). Cancelamento e devolução estornam corretamente |
| Produção | `production_register` baixa os ingredientes da ficha técnica e dá entrada no produto acabado com o custo real |
| Feiras | Saída baixa o estoque uma vez; vendas da feira não mexem no estoque central; o fechamento confere *levado = vendido + devolvido + perdido + danificado*, devolve as sobras e só pode ocorrer uma vez |
| Desperdício | Baixa o estoque e reduz o lucro, **sem** lançar nova despesa (o custo já entrou na compra) |
| Financeiro | Lançamentos nunca são excluídos — apenas cancelados com motivo. Os automáticos só são corrigidos no módulo de origem. Índice único impede lançamento duplicado da mesma origem |
| Auditoria | Toda criação/alteração das tabelas principais é registrada (Configurações → Histórico de auditoria) |

### Conceitos financeiros
- **Faturamento** = vendas (não canceladas) − devoluções, pela data da venda
- **CMV** = custo médio dos produtos no momento da venda
- **Lucro líquido estimado** = Faturamento − CMV − Perdas − Despesas operacionais + Outras receitas
  (compras de estoque não entram como despesa aqui, pois entram via CMV — evita contar duas vezes)
- **Saldo disponível** = tudo que foi efetivamente recebido − tudo que foi pago

---

## 4. Segurança e permissões
- RLS ativo em todas as tabelas; o frontend nunca acessa dados de módulos não liberados.
- **Folha de pagamento e salários**: visíveis apenas ao proprietário e a usuários com o módulo Funcionários **e** a permissão
  "Pode ver salários". Os lançamentos de folha no financeiro são marcados como confidenciais e ficam ocultos para os demais.
- Arquivos (notas, comprovantes) ficam no bucket privado `documentos` e são abertos por links temporários.

---

## 5. Notas fiscais
- **Entrada (compras):** importe o XML da NF-e em *Compras → Importar XML* (preenche fornecedor, itens, frete, desconto e vencimentos)
  ou registre em *Notas Fiscais*. Compras confirmadas com número/chave geram o registro da nota automaticamente.
- **Saída (vendas):** a emissão usa um **provedor fiscal autorizado** pela Edge Function `supabase/functions/fiscal`.
  **Nada é simulado**: sem credenciais configuradas, as notas ficam como *Apenas cadastrada* / *Aguardando envio*;
  *Autorizada* e *Rejeitada* só são gravadas a partir do retorno oficial do provedor.

### Ativar a emissão (Focus NFe)
1. Contrate o provedor e cadastre a empresa/certificado digital no painel dele.
2. Defina os parâmetros tributários **com o seu contador** (regime, CFOP, CSOSN, PIS/COFINS) e cadastre o **NCM** de cada produto vendido.
3. Publique a função e configure os segredos:
   ```bash
   npx supabase functions deploy fiscal
   npx supabase secrets set FISCAL_PROVIDER=focusnfe FISCAL_TOKEN=... FISCAL_AMBIENTE=homologacao \
     FISCAL_CNPJ_EMITENTE=00000000000000 FISCAL_CFOP=5102 FISCAL_CSOSN=102 FISCAL_PIS_CST=49 FISCAL_COFINS_CST=49
   ```
4. Teste em **homologação** antes de mudar `FISCAL_AMBIENTE=producao`.

---

## 5.1 Vitrine e cardápio público

O saldo de cada produto acabado/mercadoria é dividido em **vitrine** e **estoque** (vitrine + estoque = saldo total).

| Operação | De onde sai / para onde vai |
|---|---|
| Compra, produção, devolução, entrada manual | entra no **estoque** |
| Venda da loja | sai primeiro da **vitrine**; se faltar, do estoque |
| Produção (consumo), feira, desperdício, saída/ajuste | sai primeiro do **estoque**; a vitrine só diminui se o saldo total ficar menor que ela |
| Estoque → botão **Vitrine** (ícone de loja) | *Repor* (estoque → vitrine), *Retirar* (vitrine → estoque) ou *Contar* (informar o que há na vitrine) |

As transferências ficam no histórico `showcase_movements` e não alteram o saldo total nem os relatórios.

**Cardápio público:** `https://SEU-DOMINIO/cardapio` (na demonstração: `#/cardapio`), também pelo botão *Ver cardápio* no Estoque.
Abre **sem login**, mostra foto, preço, quantidade na vitrine e no estoque de cada produto à venda e se atualiza a cada 30 segundos.
O visitante só consegue ler a função `public_menu()`: custos, fornecedores e demais tabelas continuam bloqueados.

---

## 6. Demonstração em arquivo único (sem banco de dados)

`Otavio-Gestao-Demo.html` é o sistema completo num só arquivo: basta dar dois cliques para abrir no navegador, sem internet, servidor ou Supabase.

- Login exibido na própria tela: **usuário `admin`, senha `123`** (botão "Entrar na demonstração").
- Traz cerca de 70 dias de dados **fictícios** de uma doceria, gerados pelas próprias regras do sistema.
- Por dentro, roda o mesmo PostgreSQL (versão WebAssembly) com **as mesmas migrações** de `supabase/migrations`, então vendas, estoque, feiras, financeiro e relatórios se comportam igual ao sistema real.
- Tudo o que a pessoa fizer fica salvo só naquele navegador. A faixa no topo tem o botão **"Restaurar dados"**.
- A emissão fiscal real fica desativada na demonstração.

Para gerar de novo (por exemplo, depois de mudanças no sistema):
```bash
npm run build:demo                     # gera dist-demo/index.html
cp dist-demo/index.html Otavio-Gestao-Demo.html
```
Na primeira abertura o arquivo leva uns 15 a 20 segundos para montar o banco; nas próximas, abre rápido.

## 7. Estrutura
```
supabase/migrations/   esquema, segurança (RLS), regras de negócio, relatórios, storage
supabase/functions/    integração fiscal
src/lib/               cliente Supabase, formatação (R$, DD/MM/AAAA, fuso SP), exportação PDF/Excel, leitura de NF-e
src/components/        layout e componentes de interface reutilizáveis
src/modules/           uma pasta por módulo (dashboard, estoque, compras, vendas, producao, ...)
```
