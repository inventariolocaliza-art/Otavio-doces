import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { LogOut, Menu, X, ShieldCheck } from 'lucide-react';
import { MODULES } from '@/lib/constants';
import { useAuth } from '@/contexts/AuthContext';
import { initials } from '@/lib/format';
import { LogoCompact } from '@/components/brand/Logo';
import { MainNav, SECTION_OF_PATH, SECTION_ORDER } from './MainNav';
import { useUI } from '@/contexts/UIContext';
import { OrderAlerts } from './OrderAlerts';

function UserMenu() {
  const { profile, isOwner, signOut } = useAuth();
  return (
    <div className="glass-pill flex shrink-0 items-center gap-2.5 py-1 pl-1 pr-1.5">
      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-forest text-sm font-semibold text-gold">
        {initials(profile?.full_name || profile?.email || '?')}
      </div>
      <div className="hidden min-w-0 leading-tight xl:block">
        <p className="max-w-[140px] truncate text-sm font-semibold text-forest">{profile?.full_name || profile?.email}</p>
        <p className="flex items-center gap-1 text-[11px] text-gold-700">
          {isOwner && <ShieldCheck className="h-3 w-3" />}{isOwner ? 'Proprietário' : 'Funcionário'}
        </p>
      </div>
      <button onClick={signOut} title="Sair" aria-label="Sair" className="rounded-full p-2 text-forest/70 transition hover:bg-forest/10 hover:text-forest">
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { hasModule, profile, isOwner, signOut } = useAuth();
  const items = MODULES.filter((m) => hasModule(m.key));
  const groups: { title: string | null; mods: typeof items }[] = [
    { title: null, mods: items.filter((m) => m.key === 'dashboard') },
    ...SECTION_ORDER.map((sec) => ({
      title: { estoque: 'Estoque', vendas: 'Vendas', financeiro: 'Financeiro', operacao: 'Operação' }[sec],
      mods: items.filter((m) => SECTION_OF_PATH[m.path] === sec),
    })),
  ].filter((g) => g.mods.length > 0);
  return (
    <div className="flex h-full flex-col bg-forest text-white">
      <div className="px-5 pb-5 pt-6">
        <LogoCompact />
        <div className="mt-5 flex items-center gap-2">
          <span className="h-px flex-1 bg-gradient-to-r from-transparent to-gold/30" />
          <p className="font-caps text-[9px] font-semibold tracking-[0.35em] text-gold/70">OTÁVIO GESTÃO</p>
          <span className="h-px flex-1 bg-gradient-to-l from-transparent to-gold/30" />
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.title ?? 'inicio'} className="mb-2">
            {g.title && <p className="px-3 pb-1 pt-3 font-caps text-[10px] font-semibold uppercase tracking-[0.2em] text-gold/60">{g.title}</p>}
            <div className="space-y-0.5">
              {g.mods.map(({ key, label, path, icon: Icon }) => (
                <NavLink
                  key={key}
                  to={path}
                  end={path === '/'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
                      isActive ? 'bg-gold text-forest font-semibold shadow' : 'text-white/80 hover:bg-white/5 hover:text-gold'
                    }`
                  }
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {key === 'funcionarios' ? 'Equipe e folha' : label}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold font-semibold text-forest">
            {initials(profile?.full_name || profile?.email || '?')}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{profile?.full_name || profile?.email}</p>
            <p className="flex items-center gap-1 text-[11px] text-gold/80">
              {isOwner && <ShieldCheck className="h-3 w-3" />}
              {isOwner ? 'Proprietário' : 'Funcionário'}
            </p>
          </div>
          <button onClick={signOut} title="Sair" className="rounded-lg p-2 text-white/70 hover:bg-white/10 hover:text-gold" aria-label="Sair">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Faixa do modo demonstração (arquivo único, dados fictícios no navegador). */
function DemoBanner() {
  const { confirm } = useUI();
  async function reset() {
    const ok = await confirm({
      title: 'Restaurar dados da demonstração',
      message: 'Tudo o que foi cadastrado ou alterado neste navegador será apagado e a demonstração volta ao estado inicial.',
      confirmLabel: 'Restaurar', danger: true,
    });
    if (ok === null) return;
    (window as unknown as { __otavioResetDemo?: () => void }).__otavioResetDemo?.();
  }
  return (
    <div className="flex items-center justify-center gap-3 bg-forest px-4 py-1.5 text-center text-xs text-gold/90">
      <span><strong className="text-gold">Modo demonstração</strong> · dados fictícios, salvos apenas neste navegador</span>
      <button onClick={reset} className="rounded-full border border-gold/40 px-2.5 py-0.5 font-semibold text-gold hover:bg-gold hover:text-forest">Restaurar dados</button>
    </div>
  );
}

export function AppLayout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const current = MODULES.find((m) => (m.path === '/' ? location.pathname === '/' : location.pathname.startsWith(m.path)));

  return (
    <div className="relative isolate min-h-screen bg-cream">
      {/* Fundo desfocado nas cores da marca (atrás dos cards de vidro em todas as telas) */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute inset-0 bg-gradient-to-br from-cream via-[#EFE6D3] to-[#E3E8E1]" />
        <div className="absolute -left-24 top-10 h-[420px] w-[420px] rounded-full bg-gold/35 blur-[110px]" />
        <div className="absolute right-[-120px] top-[-60px] h-[480px] w-[480px] rounded-full bg-forest/25 blur-[120px]" />
        <div className="absolute bottom-[-140px] left-1/3 h-[420px] w-[520px] rounded-full bg-forest-300/30 blur-[120px]" />
      </div>
      {/* Menu lateral: apenas no celular/tablet (gaveta) */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-2xl animate-in">
            <button onClick={() => setOpen(false)} className="absolute right-3 top-3 z-10 rounded-lg p-1.5 text-white/80 hover:bg-white/10" aria-label="Fechar menu">
              <X className="h-5 w-5" />
            </button>
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div>
        {import.meta.env.MODE === 'demo' && <DemoBanner />}
        {/* Cabeçalho celular */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-white/60 bg-white/50 px-4 backdrop-blur-xl lg:hidden">
          <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-forest hover:bg-forest-50" aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </button>
          <span className="flex-1 font-serif text-lg font-semibold text-forest">{current?.label ?? 'Otávio Gestão'}</span>
          <OrderAlerts compact />
        </header>

        {/* Cabeçalho computador: logo · menu principal suspenso · usuário */}
        <header className="sticky top-0 z-40 hidden border-b border-white/60 bg-white/45 backdrop-blur-xl lg:block">
          <div className="mx-auto flex h-[72px] w-full max-w-[1400px] items-center gap-6 px-8">
            <NavLink to="/" className="shrink-0 rounded-2xl bg-forest px-3.5 py-2 shadow-[0_6px_20px_rgba(41,59,49,0.25)]" aria-label="Ir para a Visão Geral">
              <LogoCompact />
            </NavLink>
            <div className="flex flex-1 justify-center">
              <MainNav />
            </div>
            <OrderAlerts />
            <UserMenu />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
