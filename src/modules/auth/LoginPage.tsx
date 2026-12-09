import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { Mail, Lock, User, AlertTriangle, KeyRound } from 'lucide-react';
import { supabase, isSupabaseConfigured, loginPrefs } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { friendlyError } from '@/lib/errors';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input } from '@/components/ui/Field';
import { LogoCompact, LogoHero } from '@/components/brand/Logo';

type Mode = 'entrar' | 'cadastrar' | 'recuperar';

/** Acesso exibido na tela de login do arquivo de demonstração (dados fictícios, sem servidor). */
const DEMO_ACCESS = { user: 'admin', password: '123' };

export function LoginPage() {
  const { session, loading } = useAuth();
  const [mode, setMode] = useState<Mode>('entrar');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(() => loginPrefs.getLastUser());
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(() => loginPrefs.getRemember());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!loading && session) return <Navigate to="/" replace />;

  /** Demonstração: preenche o acesso exibido na tela e entra. */
  async function enterDemo() {
    setEmail(DEMO_ACCESS.user);
    setPassword(DEMO_ACCESS.password);
    setError(null);
    setBusy(true);
    loginPrefs.setRemember(remember);
    const { error } = await supabase.auth.signInWithPassword({ email: `${DEMO_ACCESS.user}@otavio.local`, password: DEMO_ACCESS.password });
    setBusy(false);
    if (error) setError(friendlyError(error));
    else loginPrefs.setLastUser(remember ? DEMO_ACCESS.user : null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    // No login aceita nome de usuário: "admin" → admin@otavio.local
    const login = email.trim().toLowerCase();
    const loginEmail = mode === 'entrar' && login && !login.includes('@') ? `${login}@otavio.local` : login;
    if (mode === 'entrar') {
      if (!login) return setError('Informe o usuário ou e-mail.');
      if (!password) return setError('Informe a senha.');
    } else if (!/^\S+@\S+\.\S+$/.test(login)) return setError('Informe um e-mail válido.');
    if (mode === 'cadastrar' && password.length < 6) return setError('A senha deve ter pelo menos 6 caracteres.');
    if (mode === 'cadastrar' && name.trim().length < 2) return setError('Informe seu nome.');
    setBusy(true);
    try {
      if (mode === 'entrar') {
        loginPrefs.setRemember(remember); // definir antes: decide onde a sessão será guardada
        const { error } = await supabase.auth.signInWithPassword({ email: loginEmail, password });
        if (error) throw error;
        loginPrefs.setLastUser(remember ? login : null);
      } else if (mode === 'cadastrar') {
        const { data, error } = await supabase.auth.signUp({
          email: login, password, options: { data: { full_name: name.trim() }, emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) setNotice('Conta criada! Confirme seu e-mail pelo link enviado e depois entre no sistema.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(login, { redirectTo: window.location.origin + '/redefinir-senha' });
        if (error) throw error;
        setNotice('Enviamos um link de redefinição de senha para o seu e-mail.');
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden items-center justify-center overflow-hidden bg-forest lg:flex">
        {/* brilho dourado suave ao fundo */}
        <div className="logo-glow pointer-events-none absolute h-[560px] w-[560px] rounded-full bg-[radial-gradient(circle,rgba(221,184,117,0.22)_0%,rgba(221,184,117,0)_65%)]" />
        {/* moldura fina */}
        <div className="logo-fade-in pointer-events-none absolute inset-8 rounded-[28px] border border-gold/15" style={{ animationDelay: '1.6s' }} />
        <LogoHero className="relative" />
        <p className="logo-fade-in absolute bottom-12 font-caps text-[11px] tracking-[0.5em] text-gold/60" style={{ animationDelay: '2s' }}>OTÁVIO GESTÃO</p>
      </div>

      <div className="flex items-center justify-center bg-cream px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex justify-center rounded-2xl bg-forest px-6 py-6 lg:hidden">
            <LogoCompact />
          </div>
          <h1 className="font-serif text-3xl font-semibold text-forest">
            {mode === 'entrar' ? 'Bem-vindo' : mode === 'cadastrar' ? 'Criar conta' : 'Recuperar senha'}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {mode === 'entrar'
              ? 'Acesse o sistema de gestão da doceria.'
              : mode === 'cadastrar'
                ? 'O primeiro cadastro do sistema torna-se o proprietário. Os demais aguardam liberação.'
                : 'Informe seu e-mail para receber o link de redefinição.'}
          </p>

          {import.meta.env.MODE === 'demo' && mode === 'entrar' && (
            <div className="mt-5 overflow-hidden rounded-2xl border border-gold/40 bg-white shadow-soft">
              <div className="flex items-center gap-2 bg-forest px-4 py-2.5 text-gold">
                <KeyRound className="h-4 w-4" />
                <p className="text-sm font-semibold">Acesso da demonstração</p>
              </div>
              <div className="space-y-3 p-4">
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-xl bg-cream px-3 py-2">
                    <p className="text-[11px] uppercase tracking-wide text-gray-500">Usuário</p>
                    <p className="font-mono text-base font-semibold text-forest">{DEMO_ACCESS.user}</p>
                  </div>
                  <div className="rounded-xl bg-cream px-3 py-2">
                    <p className="text-[11px] uppercase tracking-wide text-gray-500">Senha</p>
                    <p className="font-mono text-base font-semibold text-forest">{DEMO_ACCESS.password}</p>
                  </div>
                </div>
                <Button type="button" variant="secondary" className="w-full" loading={busy} onClick={enterDemo}>Entrar na demonstração</Button>
                <p className="text-[11px] leading-snug text-gray-500">Sistema completo com dados fictícios de uma doceria. Tudo o que você fizer fica salvo apenas neste navegador.</p>
              </div>
            </div>
          )}

          {!isSupabaseConfigured && (
            <div className="mt-5 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                Supabase não configurado. Crie o arquivo <code>.env</code> com <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> (veja o README).
              </span>
            </div>
          )}

          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            {mode === 'cadastrar' && (
              <div className="relative">
                <Input label="Nome completo" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="pl-9" />
                <User className="pointer-events-none absolute left-3 top-[34px] h-4 w-4 text-gray-400" />
              </div>
            )}
            <div className="relative">
              <Input label={mode === 'entrar' ? 'Usuário ou e-mail' : 'E-mail'} type={mode === 'entrar' ? 'text' : 'email'} value={email}
                onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoCapitalize="none" className="pl-9" />
              <Mail className="pointer-events-none absolute left-3 top-[34px] h-4 w-4 text-gray-400" />
            </div>
            {mode !== 'recuperar' && (
              <div className="relative">
                <Input
                  label="Senha"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'entrar' ? 'current-password' : 'new-password'}
                  className="pl-9"
                />
                <Lock className="pointer-events-none absolute left-3 top-[34px] h-4 w-4 text-gray-400" />
              </div>
            )}
            {mode === 'entrar' && (
              <Checkbox label="Lembrar de mim" hint="Mantém você conectado e guarda o usuário neste aparelho. Desmarque em computadores compartilhados."
                checked={remember} onChange={setRemember} />
            )}
            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
            <Button type="submit" size="lg" className="w-full" loading={busy}>
              {mode === 'entrar' ? 'Entrar' : mode === 'cadastrar' ? 'Criar conta' : 'Enviar link'}
            </Button>
          </form>

          <div className={`mt-6 flex-col items-center gap-2 text-sm ${import.meta.env.MODE === 'demo' ? 'hidden' : 'flex'}`}>
            {mode === 'entrar' ? (
              <>
                <button className="text-forest hover:underline" onClick={() => setMode('recuperar')}>Esqueci minha senha</button>
                <button className="text-gray-500 hover:text-forest" onClick={() => setMode('cadastrar')}>
                  Não tem conta? <span className="font-medium text-forest">Cadastre-se</span>
                </button>
              </>
            ) : (
              <button className="text-forest hover:underline" onClick={() => setMode('entrar')}>Voltar para o login</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ResetPasswordPage({ firstAccess = false }: { firstAccess?: boolean }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 6) return setMsg({ ok: false, text: 'A senha deve ter pelo menos 6 caracteres.' });
    setBusy(true);
    // limpa a marca de senha provisória; a sessão atualizada libera o sistema sozinha
    const { error } = await supabase.auth.updateUser({ password, data: { must_change_password: false } });
    setBusy(false);
    setMsg(error ? { ok: false, text: friendlyError(error) } : { ok: true, text: 'Senha alterada com sucesso! Você já pode usar o sistema.' });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-cream p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-8 shadow-soft">
        <h1 className="font-serif text-2xl font-semibold text-forest">{firstAccess ? 'Primeiro acesso' : 'Nova senha'}</h1>
        {firstAccess && <p className="text-sm text-gray-600">Sua senha é provisória. Crie uma senha pessoal para continuar.</p>}
        <Input label="Nova senha" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        {msg && <p className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{msg.text}</p>}
        <Button type="submit" className="w-full" loading={busy}>Salvar nova senha</Button>
        {msg?.ok && <a href="/" className="block text-center text-sm text-forest hover:underline">Ir para o sistema</a>}
      </form>
    </div>
  );
}
