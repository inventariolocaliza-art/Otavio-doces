// =====================================================================
// OTÁVIO GESTÃO — Edge Function "fiscal"
// Integração com provedor fiscal autorizado para emissão de NFC-e/NF-e.
//
// NADA é simulado: sem credenciais reais configuradas, a função responde
// "não configurada" e nenhuma nota muda de status.
//
// Provedor suportado nesta versão: Focus NFe (https://focusnfe.com.br).
// Variáveis (Supabase → Edge Functions → Secrets):
//   FISCAL_PROVIDER          = focusnfe
//   FISCAL_TOKEN             = token da empresa no provedor
//   FISCAL_AMBIENTE          = homologacao | producao
//   FISCAL_CNPJ_EMITENTE     = CNPJ da doceria (somente números)
//   FISCAL_CFOP              = ex.: 5102 (confirme com o contador)
//   FISCAL_CSOSN             = ex.: 102 (Simples Nacional — confirme com o contador)
//   FISCAL_PIS_CST / FISCAL_COFINS_CST = ex.: 49 (confirme com o contador)
// Os parâmetros tributários DEVEM ser validados pelo contador da empresa
// conforme regime tributário e município.
// =====================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const env = (k: string) => Deno.env.get(k) ?? '';

function providerConfig() {
  const provider = env('FISCAL_PROVIDER');
  const token = env('FISCAL_TOKEN');
  const cnpj = env('FISCAL_CNPJ_EMITENTE');
  const ambiente = env('FISCAL_AMBIENTE') || 'homologacao';
  const configured = provider === 'focusnfe' && !!token && /^\d{14}$/.test(cnpj);
  const base = ambiente === 'producao' ? 'https://api.focusnfe.com.br' : 'https://homologacao.focusnfe.com.br';
  return { provider, token, cnpj, ambiente, configured, base };
}

const PAYMENT_CODES: Record<string, string> = {
  dinheiro: '01', cartao_credito: '03', cartao_debito: '04', vale: '10', boleto: '15', pix: '17', transferencia: '18', outro: '99',
};

const UNIT_CODES: Record<string, string> = { kg: 'KG', g: 'G', l: 'L', ml: 'ML', un: 'UN', pct: 'PCT' };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);

  const url = env('SUPABASE_URL');
  const anon = env('SUPABASE_ANON_KEY');
  const service = env('SUPABASE_SERVICE_ROLE_KEY');
  const authHeader = req.headers.get('Authorization') ?? '';

  // Cliente com a identidade do usuário (respeita RLS) para validar permissão
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  const { data: allowed, error: permErr } = await userClient.rpc('has_module', { p_module: 'notas' });
  if (permErr || !allowed) return json({ error: 'Acesso negado ao módulo Notas Fiscais.' }, 403);

  const admin = createClient(url, service);
  const cfg = providerConfig();
  let body: { action?: string; invoice_id?: string };
  try { body = await req.json(); } catch { return json({ error: 'Requisição inválida.' }, 400); }

  if (body.action === 'status') {
    return json({
      configured: cfg.configured,
      provider: cfg.configured ? 'Focus NFe' : undefined,
      environment: cfg.configured ? (cfg.ambiente === 'producao' ? 'produção' : 'homologação') : undefined,
      message: cfg.configured ? undefined : 'Defina FISCAL_PROVIDER, FISCAL_TOKEN e FISCAL_CNPJ_EMITENTE nos secrets da Edge Function.',
    });
  }

  if (!cfg.configured) return json({ error: 'Emissão fiscal não configurada: nenhuma nota foi enviada.' }, 412);
  if (!body.invoice_id) return json({ error: 'Nota não informada.' }, 400);

  const { data: inv, error: invErr } = await admin.from('invoices').select('*').eq('id', body.invoice_id).single();
  if (invErr || !inv) return json({ error: 'Nota não encontrada.' }, 404);
  if (inv.direction !== 'saida') return json({ error: 'Somente notas de saída são emitidas.' }, 400);

  const endpoint = inv.model === 'NF-e' ? 'nfe' : 'nfce';
  const ref = inv.provider_ref || `otavio-${inv.id}`;
  const auth = 'Basic ' + btoa(`${cfg.token}:`);

  if (body.action === 'consultar') {
    const r = await fetch(`${cfg.base}/v2/${endpoint}/${ref}`, { headers: { Authorization: auth } });
    const data = await r.json().catch(() => ({}));
    return json(await applyResult(admin, inv.id, ref, data));
  }

  if (body.action !== 'emitir') return json({ error: 'Ação inválida.' }, 400);
  if (!['cadastrada', 'aguardando_envio', 'rejeitada'].includes(inv.status)) {
    return json({ error: `Nota com status "${inv.status}" não pode ser enviada.` }, 409);
  }
  if (!inv.sale_id) return json({ error: 'Vincule a nota a uma venda para emitir.' }, 400);

  const { data: sale } = await admin.from('sales').select('*').eq('id', inv.sale_id).single();
  const { data: items } = await admin.from('sale_items').select('*, products(name, unit, ncm, sku)').eq('sale_id', inv.sale_id);
  if (!sale || !items?.length) return json({ error: 'Venda sem itens.' }, 400);
  const missingNcm = items.filter((i: { products: { ncm: string | null } }) => !i.products?.ncm);
  if (missingNcm.length) {
    return json({ error: `Cadastre o NCM dos produtos: ${missingNcm.map((i: { products: { name: string } }) => i.products.name).join(', ')}.` }, 400);
  }

  const ratio = sale.subtotal > 0 ? sale.total / sale.subtotal : 1;
  const payload = {
    natureza_operacao: 'Venda',
    data_emissao: new Date().toISOString(),
    tipo_documento: 1,
    finalidade_emissao: 1,
    presenca_comprador: 1,
    modalidade_frete: 9,
    local_destino: 1,
    consumidor_final: 1,
    cnpj_emitente: cfg.cnpj,
    nome_destinatario: inv.customer_name || undefined,
    cpf_destinatario: inv.customer_document?.length === 11 ? inv.customer_document : undefined,
    cnpj_destinatario: inv.customer_document?.length === 14 ? inv.customer_document : undefined,
    items: items.map((i: Record<string, any>, idx: number) => {
      const bruto = Number(i.quantity) * Number(i.unit_price);
      const desconto = bruto - Number(i.total) * ratio;
      return {
        numero_item: idx + 1,
        codigo_produto: i.products.sku || String(idx + 1),
        descricao: i.products.name,
        codigo_ncm: i.products.ncm,
        cfop: env('FISCAL_CFOP') || '5102',
        unidade_comercial: UNIT_CODES[i.products.unit] ?? 'UN',
        quantidade_comercial: Number(i.quantity),
        valor_unitario_comercial: Number(i.unit_price),
        unidade_tributavel: UNIT_CODES[i.products.unit] ?? 'UN',
        quantidade_tributavel: Number(i.quantity),
        valor_unitario_tributavel: Number(i.unit_price),
        valor_bruto: Number(bruto.toFixed(2)),
        valor_desconto: desconto > 0.004 ? Number(desconto.toFixed(2)) : undefined,
        icms_origem: 0,
        icms_situacao_tributaria: env('FISCAL_CSOSN') || '102',
        pis_situacao_tributaria: env('FISCAL_PIS_CST') || '49',
        cofins_situacao_tributaria: env('FISCAL_COFINS_CST') || '49',
      };
    }),
    formas_pagamento: [{ forma_pagamento: PAYMENT_CODES[sale.payment_method] ?? '99', valor_pagamento: Number(sale.total) }],
  };

  await admin.from('invoices').update({ status: 'enviada', provider: 'focusnfe', provider_ref: ref }).eq('id', inv.id);
  const r = await fetch(`${cfg.base}/v2/${endpoint}?ref=${encodeURIComponent(ref)}`, {
    method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  const data = await r.json().catch(() => ({ mensagem: `Resposta inválida do provedor (HTTP ${r.status}).` }));
  if (!r.ok && !data.status) {
    await admin.from('invoices').update({ status: 'rejeitada', provider_message: data.mensagem ?? `Erro HTTP ${r.status}`, provider_response: data }).eq('id', inv.id);
    return json({ status: 'rejeitada', message: data.mensagem ?? `Erro HTTP ${r.status}` });
  }
  return json(await applyResult(admin, inv.id, ref, data));
});

// Aplica o retorno OFICIAL do provedor à nota
async function applyResult(admin: ReturnType<typeof createClient>, id: string, ref: string, data: Record<string, any>) {
  const st = String(data.status ?? '');
  let status = 'enviada';
  if (st === 'autorizado') status = 'autorizada';
  else if (st.startsWith('erro') || st === 'denegado') status = 'rejeitada';
  else if (st === 'cancelado') status = 'cancelada';
  const message = data.mensagem_sefaz ?? data.mensagem ?? (status === 'enviada' ? 'Processando autorização.' : undefined);
  await admin.from('invoices').update({
    status,
    provider_ref: ref,
    provider_message: message ?? null,
    provider_response: data,
    number: data.numero ? String(data.numero) : undefined,
    series: data.serie ? String(data.serie) : undefined,
    access_key: data.chave_nfe ? String(data.chave_nfe).replace(/\D/g, '') : undefined,
    authorized_at: status === 'autorizada' ? new Date().toISOString() : null,
    issue_date: status === 'autorizada' ? new Date().toISOString().slice(0, 10) : undefined,
  }).eq('id', id);
  return { status, message };
}
