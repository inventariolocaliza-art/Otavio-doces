import { lazy, Suspense, type ReactNode } from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';

// O arquivo de demonstração abre direto do computador (file://): rotas por "#" funcionam sem servidor.
const Router = import.meta.env.MODE === 'demo' ? HashRouter : BrowserRouter;
import { AuthProvider } from '@/contexts/AuthContext';
import { UIProvider } from '@/contexts/UIContext';
import { AppLayout } from '@/components/layout/AppLayout';
import { RequireAuth, RequireModule, FullScreenLoader } from '@/components/layout/Guards';
import { LoginPage, ResetPasswordPage } from '@/modules/auth/LoginPage';
import { Spinner } from '@/components/ui/Misc';
import type { ModuleKey } from '@/lib/constants';

const DashboardPage = lazy(() => import('@/modules/dashboard/DashboardPage'));
const EstoquePage = lazy(() => import('@/modules/estoque/EstoquePage'));
const ComprasPage = lazy(() => import('@/modules/compras/ComprasPage'));
const PurchaseEditor = lazy(() => import('@/modules/compras/PurchaseEditor'));
const VendasPage = lazy(() => import('@/modules/vendas/VendasPage'));
const ProducaoPage = lazy(() => import('@/modules/producao/ProducaoPage'));
const DesperdiciosPage = lazy(() => import('@/modules/desperdicios/DesperdiciosPage'));
const FeirasPage = lazy(() => import('@/modules/feiras/FeirasPage'));
const FeiraDetalhe = lazy(() => import('@/modules/feiras/FeiraDetalhe'));
const FinanceiroPage = lazy(() => import('@/modules/financeiro/FinanceiroPage'));
const NotasPage = lazy(() => import('@/modules/notas/NotasPage'));
const FuncionariosPage = lazy(() => import('@/modules/funcionarios/FuncionariosPage'));
const RelatoriosPage = lazy(() => import('@/modules/relatorios/RelatoriosPage'));
const ConfiguracoesPage = lazy(() => import('@/modules/configuracoes/ConfiguracoesPage'));
// Cardápio público: abre sem login
const CardapioPage = lazy(() => import('@/modules/cardapio/CardapioPage'));

function M({ module, children }: { module: ModuleKey; children: ReactNode }) {
  return (
    <RequireModule module={module}>
      <Suspense fallback={<Spinner />}>{children}</Suspense>
    </RequireModule>
  );
}

export default function App() {
  return (
    <Router>
      <AuthProvider>
        <UIProvider>
          <Suspense fallback={<FullScreenLoader />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
              <Route path="/cardapio" element={<CardapioPage />} />
              <Route
                element={
                  <RequireAuth>
                    <AppLayout />
                  </RequireAuth>
                }
              >
                <Route index element={<M module="dashboard"><DashboardPage /></M>} />
                <Route path="estoque" element={<M module="estoque"><EstoquePage /></M>} />
                <Route path="compras" element={<M module="compras"><ComprasPage /></M>} />
                <Route path="compras/:id" element={<M module="compras"><PurchaseEditor /></M>} />
                <Route path="vendas" element={<M module="vendas"><VendasPage /></M>} />
                <Route path="producao" element={<M module="producao"><ProducaoPage /></M>} />
                <Route path="desperdicios" element={<M module="desperdicios"><DesperdiciosPage /></M>} />
                <Route path="feiras" element={<M module="feiras"><FeirasPage /></M>} />
                <Route path="feiras/:id" element={<M module="feiras"><FeiraDetalhe /></M>} />
                <Route path="financeiro" element={<M module="financeiro"><FinanceiroPage /></M>} />
                <Route path="notas" element={<M module="notas"><NotasPage /></M>} />
                <Route path="funcionarios" element={<M module="funcionarios"><FuncionariosPage /></M>} />
                <Route path="relatorios" element={<M module="relatorios"><RelatoriosPage /></M>} />
                <Route path="configuracoes" element={<M module="configuracoes"><ConfiguracoesPage /></M>} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </Suspense>
        </UIProvider>
      </AuthProvider>
    </Router>
  );
}
