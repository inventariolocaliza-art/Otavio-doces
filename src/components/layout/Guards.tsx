import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Clock, LogOut } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { MODULES, type ModuleKey } from '@/lib/constants';
import { Restricted, Spinner } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';
import { ResetPasswordPage } from '@/modules/auth/LoginPage';

export function FullScreenLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-cream">
      <Spinner label="Carregando Otávio Gestão..." />
    </div>
  );
}

/** Exige usuário autenticado e com acesso liberado. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, profile, loading, signOut } = useAuth();
  if (loading) return <FullScreenLoader />;
  if (!session) return <Navigate to="/login" replace />;
  if (!profile) return <FullScreenLoader />;
  // conta criada pelo proprietário com senha provisória: troca obrigatória no primeiro acesso
  if (session.user.user_metadata?.must_change_password) return <ResetPasswordPage firstAccess />;
  if (!profile.active) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-forest p-4">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-2xl">
          <Clock className="mx-auto mb-3 h-10 w-10 text-gold-500" />
          <h1 className="font-serif text-2xl font-semibold text-forest">Aguardando liberação</h1>
          <p className="mt-2 text-sm text-gray-600">
            Sua conta (<strong>{profile.email}</strong>) foi criada. O proprietário precisa liberar seu acesso e definir os módulos permitidos em
            <em> Configurações → Usuários</em>.
          </p>
          <Button variant="outline" className="mt-6" icon={<LogOut className="h-4 w-4" />} onClick={signOut}>
            Sair
          </Button>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

/** Exige permissão para o módulo. */
export function RequireModule({ module, children }: { module: ModuleKey; children: ReactNode }) {
  const { hasModule } = useAuth();
  if (!hasModule(module)) {
    if (module === 'dashboard') {
      const first = MODULES.find((m) => hasModule(m.key));
      if (first) return <Navigate to={first.path} replace />;
    }
    return <Restricted message={`Seu usuário não tem acesso ao módulo "${MODULES.find((m) => m.key === module)?.label}".`} />;
  }
  return <>{children}</>;
}
