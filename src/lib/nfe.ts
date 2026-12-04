/**
 * Leitura de XML de NF-e (modelo 55/65) para importação de compras.
 * Lê os dados reais do documento fornecido pelo fornecedor — nada é simulado.
 */
export interface NfeItem {
  code: string;
  description: string;
  ncm: string | null;
  unit: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface NfeData {
  accessKey: string | null;
  number: string | null;
  series: string | null;
  issueDate: string | null; // YYYY-MM-DD
  supplierName: string | null;
  supplierTradeName: string | null;
  supplierDocument: string | null;
  supplierPhone: string | null;
  supplierAddress: string | null;
  freight: number;
  discount: number;
  total: number;
  authorized: boolean;
  dueDates: string[];
  items: NfeItem[];
}

function text(el: Element | Document | null | undefined, tag: string): string | null {
  if (!el) return null;
  const found = el.getElementsByTagName(tag)[0];
  return found?.textContent?.trim() || null;
}

function n(v: string | null): number {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
}

export function parseNfeXml(xml: string): NfeData {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Arquivo XML inválido.');
  const infNFe = doc.getElementsByTagName('infNFe')[0];
  if (!infNFe) throw new Error('O arquivo não parece ser uma NF-e (tag infNFe não encontrada).');

  const ide = infNFe.getElementsByTagName('ide')[0];
  const emit = infNFe.getElementsByTagName('emit')[0];
  const ender = emit?.getElementsByTagName('enderEmit')[0];
  const tot = infNFe.getElementsByTagName('ICMSTot')[0];
  const idAttr = infNFe.getAttribute('Id');
  const chNFe = text(doc, 'chNFe') ?? (idAttr ? idAttr.replace(/^NFe/, '') : null);
  const cStat = text(doc.getElementsByTagName('protNFe')[0], 'cStat');
  const dh = text(ide, 'dhEmi') ?? text(ide, 'dEmi');

  const items: NfeItem[] = Array.from(infNFe.getElementsByTagName('det')).map((det) => {
    const prod = det.getElementsByTagName('prod')[0];
    return {
      code: text(prod, 'cProd') ?? '',
      description: text(prod, 'xProd') ?? '',
      ncm: text(prod, 'NCM'),
      unit: (text(prod, 'uCom') ?? '').toLowerCase(),
      quantity: n(text(prod, 'qCom')),
      unitPrice: n(text(prod, 'vUnCom')),
      total: n(text(prod, 'vProd')),
    };
  });

  const addr = ender
    ? [text(ender, 'xLgr'), text(ender, 'nro'), text(ender, 'xBairro'), text(ender, 'xMun'), text(ender, 'UF')].filter(Boolean).join(', ')
    : null;

  return {
    accessKey: chNFe,
    number: text(ide, 'nNF'),
    series: text(ide, 'serie'),
    issueDate: dh ? dh.slice(0, 10) : null,
    supplierName: text(emit, 'xNome'),
    supplierTradeName: text(emit, 'xFant'),
    supplierDocument: text(emit, 'CNPJ') ?? text(emit, 'CPF'),
    supplierPhone: text(ender, 'fone'),
    supplierAddress: addr,
    freight: n(text(tot, 'vFrete')),
    discount: n(text(tot, 'vDesc')),
    total: n(text(tot, 'vNF')),
    authorized: cStat === '100',
    dueDates: Array.from(infNFe.getElementsByTagName('dup')).map((d) => text(d, 'dVenc')).filter(Boolean) as string[],
    items,
  };
}

/** Mapeia unidade comercial da NF-e para as unidades do sistema */
export function mapUnit(u: string): string {
  const s = u.toLowerCase().replace(/[^a-z]/g, '');
  if (['kg', 'kgs', 'quilo'].includes(s)) return 'kg';
  if (['g', 'gr', 'grs', 'grama'].includes(s)) return 'g';
  if (['l', 'lt', 'lts', 'litro'].includes(s)) return 'l';
  if (['ml'].includes(s)) return 'ml';
  if (['pct', 'pc', 'pac', 'pacote', 'fd', 'cx'].includes(s)) return 'pct';
  return 'un';
}
