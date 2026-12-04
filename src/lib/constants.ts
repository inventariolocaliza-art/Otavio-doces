import {
  LayoutDashboard, Package, ShoppingCart, Receipt, ChefHat, Trash2, Store, Wallet, FileText, Users, BarChart3, Settings,
  type LucideIcon,
} from 'lucide-react';

export type ModuleKey =
  | 'dashboard' | 'estoque' | 'compras' | 'vendas' | 'producao' | 'desperdicios'
  | 'feiras' | 'financeiro' | 'notas' | 'funcionarios' | 'relatorios' | 'configuracoes';

export interface ModuleDef { key: ModuleKey; label: string; path: string; icon: LucideIcon; description: string }

export const MODULES: ModuleDef[] = [
  { key: 'dashboard', label: 'Visão Geral', path: '/', icon: LayoutDashboard, description: 'Indicadores e gráficos do negócio' },
  { key: 'estoque', label: 'Estoque', path: '/estoque', icon: Package, description: 'Produtos, ingredientes, movimentações e inventário' },
  { key: 'compras', label: 'Compras', path: '/compras', icon: ShoppingCart, description: 'Compras e fornecedores' },
  { key: 'vendas', label: 'Vendas', path: '/vendas', icon: Receipt, description: 'Vendas, encomendas, cancelamentos e devoluções' },
  { key: 'producao', label: 'Produção', path: '/producao', icon: ChefHat, description: 'Fichas técnicas e planejamento da produção' },
  { key: 'desperdicios', label: 'Desperdícios', path: '/desperdicios', icon: Trash2, description: 'Registro e análise de perdas' },
  { key: 'feiras', label: 'Feiras', path: '/feiras', icon: Store, description: 'Controle completo de cada feira' },
  { key: 'financeiro', label: 'Financeiro', path: '/financeiro', icon: Wallet, description: 'Contas, fluxo de caixa e resultado' },
  { key: 'notas', label: 'Notas Fiscais', path: '/notas', icon: FileText, description: 'Documentos fiscais de compra e venda' },
  { key: 'funcionarios', label: 'Funcionários', path: '/funcionarios', icon: Users, description: 'Cadastro e folha de pagamento (restrito)' },
  { key: 'relatorios', label: 'Relatórios', path: '/relatorios', icon: BarChart3, description: 'Relatórios com exportação PDF e Excel' },
  { key: 'configuracoes', label: 'Configurações', path: '/configuracoes', icon: Settings, description: 'Usuários, permissões e cadastros gerais' },
];

export type Option<T extends string = string> = { value: T; label: string };

export const UNITS: Option[] = [
  { value: 'kg', label: 'Quilograma (kg)' },
  { value: 'g', label: 'Grama (g)' },
  { value: 'l', label: 'Litro (l)' },
  { value: 'ml', label: 'Mililitro (ml)' },
  { value: 'un', label: 'Unidade (un)' },
  { value: 'pct', label: 'Pacote (pct)' },
];

export const PRODUCT_KINDS: Option[] = [
  { value: 'ingrediente', label: 'Ingrediente' },
  { value: 'embalagem', label: 'Embalagem' },
  { value: 'produto_acabado', label: 'Produto acabado' },
  { value: 'mercadoria', label: 'Mercadoria (revenda)' },
];

export const PAYMENT_METHODS: Option[] = [
  { value: 'pix', label: 'Pix' },
  { value: 'dinheiro', label: 'Dinheiro' },
  { value: 'cartao_credito', label: 'Cartão de crédito' },
  { value: 'cartao_debito', label: 'Cartão de débito' },
  { value: 'boleto', label: 'Boleto' },
  { value: 'transferencia', label: 'Transferência' },
  { value: 'vale', label: 'Vale' },
  { value: 'outro', label: 'Outro' },
];

export const SALE_ORIGINS: Option[] = [
  { value: 'loja', label: 'Doceria (balcão)' },
  { value: 'encomenda', label: 'Encomenda' },
  { value: 'delivery', label: 'Delivery' },
  { value: 'feira', label: 'Feira' },
  { value: 'outro', label: 'Outro' },
];

export const WASTE_REASONS: Option[] = [
  { value: 'vencido', label: 'Produto vencido' },
  { value: 'erro_producao', label: 'Erro na produção' },
  { value: 'danificado', label: 'Produto danificado' },
  { value: 'sobra_producao', label: 'Sobra de produção' },
  { value: 'armazenamento', label: 'Problema de armazenamento' },
  { value: 'outros', label: 'Outros' },
];

export const FAIR_EXPENSE_CATEGORIES: Option[] = [
  { value: 'taxa_participacao', label: 'Taxa de participação' },
  { value: 'alimentacao', label: 'Alimentação' },
  { value: 'estacionamento', label: 'Estacionamento' },
  { value: 'materiais', label: 'Materiais utilizados' },
  { value: 'outros', label: 'Outras despesas' },
];

export const CONTRACT_TYPES: Option[] = [
  { value: 'clt', label: 'CLT' },
  { value: 'pj', label: 'PJ' },
  { value: 'temporario', label: 'Temporário' },
  { value: 'estagio', label: 'Estágio' },
  { value: 'diarista', label: 'Diarista' },
  { value: 'informal', label: 'Informal' },
];

export const EMPLOYEE_STATUS: Option[] = [
  { value: 'ativo', label: 'Ativo' },
  { value: 'ferias', label: 'Férias' },
  { value: 'afastado', label: 'Afastado' },
  { value: 'desligado', label: 'Desligado' },
];

export const PAYROLL_TYPES: Option[] = [
  { value: 'salario', label: 'Salário' },
  { value: 'adiantamento', label: 'Adiantamento' },
  { value: 'bonus', label: 'Bônus' },
  { value: 'hora_extra', label: 'Hora extra' },
  { value: 'vale_transporte', label: 'Vale-transporte' },
  { value: 'vale_alimentacao', label: 'Vale-alimentação' },
  { value: 'desconto', label: 'Desconto' },
  { value: 'outro', label: 'Outro' },
];

export const MOVEMENT_TYPES: Record<string, string> = {
  saldo_inicial: 'Saldo inicial',
  compra: 'Compra',
  cancelamento_compra: 'Cancelamento de compra',
  venda: 'Venda',
  cancelamento_venda: 'Cancelamento de venda',
  devolucao_venda: 'Devolução de venda',
  producao_entrada: 'Produção (entrada)',
  producao_consumo: 'Produção (consumo)',
  desperdicio: 'Desperdício',
  estorno_desperdicio: 'Estorno de desperdício',
  feira_saida: 'Saída para feira',
  feira_retorno: 'Retorno de feira',
  entrada_manual: 'Entrada manual',
  saida_manual: 'Saída manual',
  ajuste_entrada: 'Ajuste (entrada)',
  ajuste_saida: 'Ajuste (saída)',
  inventario: 'Inventário',
};

export const INVOICE_STATUS: Option[] = [
  { value: 'cadastrada', label: 'Apenas cadastrada' },
  { value: 'aguardando_envio', label: 'Aguardando envio' },
  { value: 'enviada', label: 'Enviada (processando)' },
  { value: 'autorizada', label: 'Autorizada' },
  { value: 'rejeitada', label: 'Rejeitada' },
  { value: 'cancelada', label: 'Cancelada' },
];

export function label(options: Option[], value: string | null | undefined): string {
  if (!value) return '—';
  return options.find((o) => o.value === value)?.label ?? value;
}

export type Tone = 'neutral' | 'green' | 'gold' | 'red' | 'blue' | 'amber' | 'gray';

export const STATUS_TONES: Record<string, { label: string; tone: Tone }> = {
  // genéricos
  rascunho: { label: 'Rascunho', tone: 'gray' },
  confirmada: { label: 'Confirmada', tone: 'green' },
  cancelada: { label: 'Cancelada', tone: 'red' },
  cancelado: { label: 'Cancelado', tone: 'red' },
  pendente: { label: 'Pendente', tone: 'amber' },
  pago: { label: 'Pago', tone: 'green' },
  // pedidos do site
  novo: { label: 'Novo', tone: 'amber' },
  confirmado: { label: 'Confirmado', tone: 'blue' },
  pronto: { label: 'Pronto', tone: 'green' },
  // vendas
  concluida: { label: 'Concluída', tone: 'green' },
  devolvida_parcial: { label: 'Devolução parcial', tone: 'amber' },
  devolvida: { label: 'Devolvida', tone: 'gray' },
  // produção
  planejado: { label: 'Planejado', tone: 'blue' },
  em_producao: { label: 'Em produção', tone: 'amber' },
  concluido: { label: 'Concluído', tone: 'green' },
  // feiras
  planejada: { label: 'Planejada', tone: 'blue' },
  em_andamento: { label: 'Em andamento', tone: 'amber' },
  encerrada: { label: 'Encerrada', tone: 'green' },
  // desperdício
  ativo: { label: 'Ativo', tone: 'green' },
  estornado: { label: 'Estornado', tone: 'gray' },
  ativa: { label: 'Ativa', tone: 'green' },
  // funcionários
  ferias: { label: 'Férias', tone: 'blue' },
  afastado: { label: 'Afastado', tone: 'amber' },
  desligado: { label: 'Desligado', tone: 'gray' },
  // notas
  cadastrada: { label: 'Apenas cadastrada', tone: 'gray' },
  aguardando_envio: { label: 'Aguardando envio', tone: 'amber' },
  enviada: { label: 'Enviada', tone: 'blue' },
  autorizada: { label: 'Autorizada', tone: 'green' },
  rejeitada: { label: 'Rejeitada', tone: 'red' },
};
