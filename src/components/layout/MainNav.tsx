import { useLocation } from 'react-router-dom';
import {
  Package, ArrowLeftRight, ClipboardCheck, Bell, Tags, ShoppingCart, Truck, Trash2, PackagePlus,
  Receipt, PieChart, Store, Trophy, Wallet, AlertCircle, HandCoins, TrendingUp, FileSpreadsheet, Layers, FileText, BadgeDollarSign,
  Factory, BookOpen, History, Users, BarChart3, Settings, ChefHat, CirclePlus, ShoppingBag,
} from 'lucide-react';
import { DropdownNavigation, type NavItem, type NavSubItem } from '@/components/ui/dropdown-navigation';
import { useAuth } from '@/contexts/AuthContext';
import type { ModuleKey } from '@/lib/constants';

type Item = NavSubItem & { module: ModuleKey };
type Group = { title: string; items: Item[] };
export type SectionKey = 'estoque' | 'vendas' | 'financeiro' | 'operacao';

/** A qual aba do menu pertence cada tela (para destacar a aba ativa). */
export const SECTION_OF_PATH: Record<string, SectionKey> = {
  '/estoque': 'estoque', '/compras': 'estoque', '/desperdicios': 'estoque',
  '/vendas': 'vendas', '/feiras': 'vendas',
  '/financeiro': 'financeiro', '/notas': 'financeiro',
  '/funcionarios': 'financeiro', '/producao': 'operacao', '/relatorios': 'operacao', '/configuracoes': 'operacao',
};

export function sectionOf(pathname: string): SectionKey | null {
  const base = '/' + (pathname.split('/')[1] ?? '');
  return SECTION_OF_PATH[base] ?? null;
}

const i = (label: string, description: string, icon: Item['icon'], to: string, module: ModuleKey): Item => ({ label, description, icon, to, module });

const SECTIONS: { key: SectionKey; label: string; groups: Group[] }[] = [
  {
    key: 'estoque',
    label: 'Estoque',
    groups: [
      {
        title: 'Produtos',
        items: [
          i('Produtos', 'Saldos, custos e fotos', Package, '/estoque?aba=produtos', 'estoque'),
          i('Movimentações', 'Histórico de entradas e saídas', ArrowLeftRight, '/estoque?aba=movimentacoes', 'estoque'),
          i('Inventário físico', 'Contagem e ajuste de saldos', ClipboardCheck, '/estoque?aba=inventario', 'estoque'),
          i('Alertas', 'Estoque baixo e validade', Bell, '/estoque?aba=alertas', 'estoque'),
          i('Categorias', 'Organização dos produtos', Tags, '/estoque?aba=categorias', 'estoque'),
        ],
      },
      {
        title: 'Compras e perdas',
        items: [
          i('Compras', 'Histórico de compras', ShoppingCart, '/compras?aba=compras', 'compras'),
          i('Fornecedores', 'Cadastro e histórico', Truck, '/compras?aba=fornecedores', 'compras'),
          i('Desperdícios', 'Perdas e motivos', Trash2, '/desperdicios', 'desperdicios'),
        ],
      },
      {
        title: 'Registrar',
        items: [
          i('Novo produto', 'Ingrediente, embalagem ou doce', PackagePlus, '/estoque?acao=nova', 'estoque'),
          i('Nova compra', 'Manual ou pelo XML da NF-e', CirclePlus, '/compras/nova', 'compras'),
          i('Registrar perda', 'Vencido, danificado, sobra...', Trash2, '/desperdicios?acao=nova', 'desperdicios'),
        ],
      },
    ],
  },
  {
    key: 'vendas',
    label: 'Vendas',
    groups: [
      {
        title: 'Vendas',
        items: [
          i('Histórico de vendas', 'Balcão, encomendas e delivery', Receipt, '/vendas?aba=vendas', 'vendas'),
          i('Pedidos do site', 'Pedidos feitos no cardápio online', ShoppingBag, '/vendas?aba=pedidos', 'vendas'),
          i('Produtos e origens', 'Mais vendidos e faturamento por origem', PieChart, '/vendas?aba=analise', 'vendas'),
        ],
      },
      {
        title: 'Feiras',
        items: [
          i('Feiras', 'Saída, vendas e fechamento', Store, '/feiras?aba=feiras', 'feiras'),
          i('Comparativo de feiras', 'Quais feiras rendem mais', Trophy, '/feiras?aba=comparativo', 'feiras'),
        ],
      },
      {
        title: 'Registrar',
        items: [
          i('Nova venda', 'Balcão, encomenda ou delivery', CirclePlus, '/vendas?acao=nova', 'vendas'),
          i('Nova feira', 'Cadastrar o próximo evento', Store, '/feiras?acao=nova', 'feiras'),
        ],
      },
    ],
  },
  {
    key: 'financeiro',
    label: 'Financeiro',
    groups: [
      {
        title: 'Movimento',
        items: [
          i('Lançamentos', 'Receitas e despesas', Wallet, '/financeiro?aba=lancamentos', 'financeiro'),
          i('Contas a pagar', 'Vencidas e a vencer', AlertCircle, '/financeiro?aba=pagar', 'financeiro'),
          i('Contas a receber', 'Encomendas e valores pendentes', HandCoins, '/financeiro?aba=receber', 'financeiro'),
          i('Novo lançamento', 'Receita ou despesa avulsa', CirclePlus, '/financeiro?acao=nova', 'financeiro'),
        ],
      },
      {
        title: 'Resultado',
        items: [
          i('Fluxo de caixa', 'Entradas, saídas e saldo', TrendingUp, '/financeiro?aba=fluxo', 'financeiro'),
          i('Resultado (DRE)', 'Lucro mês a mês', FileSpreadsheet, '/financeiro?aba=resultado', 'financeiro'),
          i('Categorias', 'Organização das contas', Layers, '/financeiro?aba=categorias', 'financeiro'),
        ],
      },
      {
        title: 'Pessoas e documentos',
        items: [
          i('Notas fiscais', 'Notas de compra e venda', FileText, '/notas', 'notas'),
          i('Equipe', 'Cadastro de funcionários (restrito)', Users, '/funcionarios?aba=funcionarios', 'funcionarios'),
          i('Folha de pagamento', 'Salários e pagamentos (restrito)', BadgeDollarSign, '/funcionarios?aba=folha', 'funcionarios'),
        ],
      },
    ],
  },
  {
    key: 'operacao',
    label: 'Operação',
    groups: [
      {
        title: 'Produção',
        items: [
          i('Produção do dia', 'Planejado × produzido', Factory, '/producao?aba=planejamento', 'producao'),
          i('Fichas técnicas', 'Receitas, custos e rendimento', BookOpen, '/producao?aba=fichas', 'producao'),
          i('Histórico de produção', 'Por produto e período', History, '/producao?aba=historico', 'producao'),
          i('Planejar produção', 'A partir das fichas técnicas', ChefHat, '/producao?acao=nova', 'producao'),
        ],
      },
      {
        title: 'Gestão do sistema',
        items: [
          i('Relatórios', 'Exportação em PDF e Excel', BarChart3, '/relatorios', 'relatorios'),
          i('Configurações', 'Usuários, permissões e auditoria', Settings, '/configuracoes', 'configuracoes'),
        ],
      },
    ],
  },
];

/** Ordem das abas no menu (topo e gaveta do celular). */
export const SECTION_ORDER: SectionKey[] = ['vendas', 'estoque', 'operacao', 'financeiro'];

/** Grupos visíveis para o usuário (usado também pela gaveta do celular). */
export function useMenuSections() {
  const { hasModule, canPayroll } = useAuth();
  const allowed = (it: Item) => hasModule(it.module) && (it.module !== 'funcionarios' || canPayroll);
  const ordered = SECTION_ORDER.map((k) => SECTIONS.find((s) => s.key === k)!);
  return ordered.map((s) => ({
    ...s,
    groups: s.groups.map((g) => ({ title: g.title, items: g.items.filter(allowed) })).filter((g) => g.items.length > 0),
  })).filter((s) => s.groups.length > 0);
}

/** Navegação principal (desktop): abas por assunto com painéis suspensos. */
export function MainNav() {
  const { hasModule } = useAuth();
  const { pathname } = useLocation();
  const sections = useMenuSections();
  const current = sectionOf(pathname);

  const items: NavItem[] = [];
  if (hasModule('dashboard')) items.push({ id: 0, label: 'Visão Geral', link: '/', active: pathname === '/' });
  sections.forEach((s, idx) => items.push({ id: idx + 1, label: s.label, subMenus: s.groups, active: current === s.key }));
  if (!items.length) return null;
  return <DropdownNavigation navItems={items} />;
}
