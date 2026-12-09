import { useEffect, useState } from 'react';
import { Pencil, ShieldCheck, UserCheck, UserX, Eye, UserPlus } from 'lucide-react';
import { supabase, signupClient, must } from '@/lib/supabase';
import type { AuditLog, Profile } from '@/lib/types';
import { MODULES, type ModuleKey } from '@/lib/constants';
import { fmtDateTime, tsRange } from '@/lib/format';
import { periodRange } from '@/lib/periods';
import { friendlyError } from '@/lib/errors';
import { fmtPhone, waNumber } from '@/lib/whatsapp';
import { useFetch } from '@/hooks/useFetch';
import { useAuth } from '@/contexts/AuthContext';
import { useUI } from '@/contexts/UIContext';
import { Badge, Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, Select } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { PageHeader, PeriodFilter, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';

type Tab = 'usuarios' | 'site' | 'perfil' | 'auditoria';

export default function ConfiguracoesPage() {
  const { isOwner } = useAuth();
  const [tab, setTab] = useState<Tab>(isOwner ? 'usuarios' : 'perfil');
  const tabs: { value: Tab; label: string }[] = isOwner
    ? [{ value: 'usuarios', label: 'Usuários e permissões' }, { value: 'site', label: 'Site e pedidos' }, { value: 'perfil', label: 'Meu perfil' }, { value: 'auditoria', label: 'Histórico de auditoria' }]
    : [{ value: 'perfil', label: 'Meu perfil' }];
  return (
    <div>
      <PageHeader title="Configurações" subtitle="Usuários, permissões e preferências" />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'usuarios' && isOwner && <UsersTab />}
      {tab === 'site' && isOwner && <SiteTab />}
      {tab === 'perfil' && <ProfileTab />}
      {tab === 'auditoria' && isOwner && <AuditTab />}
    </div>
  );
}

function SiteTab() {
  const { toast } = useUI();
  const [whats, setWhats] = useState('');
  const [accept, setAccept] = useState(true);
  const [busy, setBusy] = useState(false);
  const settings = useFetch(async () => {
    const rows = must(await supabase.from('store_settings').select('*').eq('id', 1)) as { whatsapp_number: string | null; accept_orders: boolean }[];
    return rows[0] ?? null;
  }, []);
  useEffect(() => {
    if (settings.data) { setWhats(fmtPhone(settings.data.whatsapp_number)); setAccept(settings.data.accept_orders); }
  }, [settings.data]);

  async function save() {
    const digits = waNumber(whats);
    if (whats.trim() && digits.length < 12) return toast.error('Informe o WhatsApp com DDD, ex.: (11) 99999-8888.');
    setBusy(true);
    const { error } = await supabase.from('store_settings').update({ whatsapp_number: digits || null, accept_orders: accept, updated_at: new Date().toISOString() }).eq('id', 1);
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('Configurações do site salvas.');
    settings.reload();
  }

  const link = `${location.origin}${import.meta.env.MODE === 'demo' ? location.pathname + '#' : ''}/cardapio`;
  return (
    <Card title="Cardápio online e pedidos" subtitle="O que aparece para o cliente no site">
      <div className="max-w-xl space-y-5">
        <div>
          <p className="text-sm font-medium text-forest">Endereço do cardápio</p>
          <a href={link} target="_blank" rel="noopener noreferrer" className="break-all text-sm text-gold-700 underline">{link}</a>
        </div>
        <Checkbox label="Receber pedidos pelo site" checked={accept} onChange={setAccept}
          hint="Desligado, o cardápio continua no ar, mas sem o botão “Pedir”." />
        <Input label="WhatsApp da loja" placeholder="(11) 99999-8888" value={whats} onChange={(e) => setWhats(e.target.value)} inputMode="tel"
          hint="Depois de fazer o pedido, o cliente envia o resumo para este número com um toque. Os pedidos também aparecem em Vendas → Pedidos do site, com aviso sonoro." />
        <Button onClick={save} loading={busy}>Salvar</Button>
      </div>
    </Card>
  );
}

function UsersTab() {
  const { profile: me, refreshProfile } = useAuth();
  const users = useFetch(async () => must(await supabase.from('profiles').select('*').order('created_at')) as Profile[], []);
  const [edit, setEdit] = useState<Profile | null>(null);
  const [creating, setCreating] = useState(false);
  const pending = (users.data ?? []).filter((u) => !u.active && u.modules.length === 0);

  return (
    <div className="space-y-5">
      {pending.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>{pending.length} usuário(s) aguardando liberação.</strong> Clique em editar para ativar e escolher os módulos permitidos.
        </div>
      )}
      <Card padded={false} title="Usuários do sistema" subtitle="Crie o acesso aqui ou peça ao funcionário para se cadastrar na tela de login."
        actions={<Button onClick={() => setCreating(true)}><UserPlus className="h-4 w-4" />Novo usuário</Button>}>
        <DataTable rows={users.data} loading={users.loading} error={users.error} rowKey={(u) => u.id}
          columns={[
            { key: 'n', header: 'Usuário', render: (u) => <div><p className="font-medium">{u.full_name || '—'} {u.id === me?.id && <span className="text-xs text-gray-400">(você)</span>}</p><p className="text-xs text-gray-500">{u.email}</p></div> },
            { key: 'r', header: 'Perfil', render: (u) => u.role === 'owner' ? <Badge tone="gold"><ShieldCheck className="h-3 w-3" />Proprietário</Badge> : <Badge>Funcionário</Badge> },
            { key: 's', header: 'Acesso', render: (u) => u.active ? <Badge tone="green"><UserCheck className="h-3 w-3" />Liberado</Badge> : <Badge tone="red"><UserX className="h-3 w-3" />Bloqueado</Badge> },
            {
              key: 'm', header: 'Módulos', hideOnMobile: true,
              render: (u) => u.role === 'owner' ? <span className="text-xs text-gray-500">Todos</span> : (
                <div className="flex max-w-md flex-wrap gap-1">
                  {u.modules.length === 0 ? <span className="text-xs text-gray-400">nenhum</span> : u.modules.map((m) => <Badge key={m} tone="neutral">{MODULES.find((x) => x.key === m)?.label ?? m}</Badge>)}
                  {u.can_view_payroll && <Badge tone="gold">folha</Badge>}
                </div>
              ),
            },
            { key: 'a', header: '', align: 'right', render: (u) => <Button size="icon" variant="ghost" onClick={() => setEdit(u)} title="Editar permissões"><Pencil className="h-4 w-4" /></Button> },
          ]} />
      </Card>
      <UserModal user={edit} onClose={() => setEdit(null)} onSaved={() => { users.reload(); refreshProfile(); }} />
      {creating && <NewUserModal onClose={() => setCreating(false)} onCreated={(p) => { setCreating(false); users.reload(); setEdit(p); }} />}
    </div>
  );
}

function NewUserModal({ onClose, onCreated }: { onClose: () => void; onCreated: (p: Profile) => void }) {
  const { toast } = useUI();
  const [name, setName] = useState('');
  const [login, setLogin] = useState('');
  const [pwd, setPwd] = useState('');
  const [busy, setBusy] = useState(false);

  async function create() {
    const l = login.trim().toLowerCase();
    // igual ao login: nome de usuário sem "@" vira usuario@otavio.local
    const email = l.includes('@') ? l : `${l}@otavio.local`;
    if (name.trim().length < 2) return toast.error('Informe o nome.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast.error('Informe um usuário ou e-mail válido.');
    if (!pwd) return toast.error('Informe a senha provisória.');
    setBusy(true);
    try {
      const { data, error } = await signupClient.auth.signUp({ email, password: pwd, options: { data: { full_name: name.trim(), must_change_password: true } } });
      if (error) throw error;
      // Supabase devolve usuário sem identidades quando o e-mail já existe
      if (!data.user || data.user.identities?.length === 0) throw new Error('Já existe um usuário com esse e-mail.');
      if (data.session) await signupClient.auth.signOut();
      const profile = must(await supabase.from('profiles').select('*').eq('id', data.user.id).single()) as Profile;
      toast.success(data.session ? 'Usuário criado. Agora escolha os módulos e libere o acesso.' : 'Usuário criado. Ele precisa confirmar pelo link enviado ao e-mail antes de entrar.');
      onCreated(profile);
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Novo usuário"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={create} loading={busy}>Criar usuário</Button></>}>
      <div className="space-y-4">
        <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        <Input label="Usuário ou e-mail" value={login} onChange={(e) => setLogin(e.target.value)} autoCapitalize="none" autoComplete="off"
          hint="Pode ser só um nome, ex.: maria. Ela entra com esse nome e a senha abaixo." />
        <Input label="Senha provisória" value={pwd} onChange={(e) => setPwd(e.target.value)} autoComplete="off" placeholder="123"
          hint="No primeiro acesso o sistema pede para a pessoa criar a própria senha." />
      </div>
    </Modal>
  );
}

function UserModal({ user, onClose, onSaved }: { user: Profile | null; onClose: () => void; onSaved: () => void }) {
  const { toast, confirm } = useUI();
  const [f, setF] = useState<{ full_name: string; role: Profile['role']; active: boolean; modules: ModuleKey[]; can_view_payroll: boolean; allow_negative_stock: boolean }>({
    full_name: '', role: 'employee', active: false, modules: [], can_view_payroll: false, allow_negative_stock: false,
  });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (user) setF({ full_name: user.full_name, role: user.role, active: user.active, modules: user.modules, can_view_payroll: user.can_view_payroll, allow_negative_stock: user.allow_negative_stock });
  }, [user]);
  if (!user) return null;
  const toggle = (m: ModuleKey) => setF((x) => ({ ...x, modules: x.modules.includes(m) ? x.modules.filter((y) => y !== m) : [...x.modules, m] }));
  const isOwnerRole = f.role === 'owner';

  async function save() {
    if (f.role === 'owner' && user!.role !== 'owner') {
      const ok = await confirm({ title: 'Conceder perfil de proprietário', message: `${user!.full_name || user!.email} terá acesso administrativo completo, inclusive à folha de pagamento e à gestão de usuários.`, confirmLabel: 'Conceder', danger: true });
      if (ok === null) return;
    }
    setBusy(true);
    const { error } = await supabase.from('profiles').update({
      full_name: f.full_name.trim(), role: f.role, active: f.active, modules: f.role === 'owner' ? MODULES.map((m) => m.key) : f.modules,
      can_view_payroll: f.role === 'owner' ? true : f.can_view_payroll && f.modules.includes('funcionarios'), allow_negative_stock: f.allow_negative_stock,
    }).eq('id', user!.id);
    setBusy(false);
    if (error) return toast.error(friendlyError(error));
    toast.success('Permissões atualizadas.');
    onSaved();
    onClose();
  }

  return (
    <Modal open onClose={onClose} title="Permissões do usuário" subtitle={user.email ?? ''} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Nome" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
          <Select label="Perfil" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Profile['role'] })}
            options={[{ value: 'employee', label: 'Funcionário' }, { value: 'owner', label: 'Proprietário' }]} />
        </div>
        <Checkbox label="Acesso liberado" hint="Desmarque para bloquear imediatamente o acesso deste usuário ao sistema." checked={f.active} onChange={(v) => setF({ ...f, active: v })} />
        {!isOwnerRole && (
          <>
            <div>
              <p className="mb-2 text-sm font-medium text-forest">Módulos liberados</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {MODULES.map((m) => (
                  <label key={m.key} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${f.modules.includes(m.key) ? 'border-gold bg-gold-50' : 'border-gray-200 hover:border-forest-200'}`}>
                    <input type="checkbox" className="mt-1 accent-[#293B31]" checked={f.modules.includes(m.key)} onChange={() => toggle(m.key)} />
                    <span><span className="flex items-center gap-1.5 text-sm font-medium"><m.icon className="h-4 w-4" />{m.label}</span><span className="text-xs text-gray-500">{m.description}</span></span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-3 rounded-xl border border-gold-200 bg-gold-50/50 p-4">
              <p className="text-sm font-medium text-forest">Permissões especiais</p>
              <Checkbox label="Pode ver salários e folha de pagamento" hint="Exige o módulo Funcionários. Informação confidencial." disabled={!f.modules.includes('funcionarios')}
                checked={f.can_view_payroll && f.modules.includes('funcionarios')} onChange={(v) => setF({ ...f, can_view_payroll: v })} />
              <Checkbox label="Pode autorizar estoque negativo" hint="Permite confirmar operações mesmo sem saldo suficiente (fica registrado na auditoria)." checked={f.allow_negative_stock} onChange={(v) => setF({ ...f, allow_negative_stock: v })} />
            </div>
          </>
        )}
        {isOwnerRole && <p className="rounded-xl bg-cream p-3 text-sm text-gray-700">Proprietários têm acesso completo a todos os módulos, à folha de pagamento e à gestão de usuários.</p>}
      </div>
    </Modal>
  );
}

function ProfileTab() {
  const { profile, refreshProfile } = useAuth();
  const { toast } = useUI();
  const [name, setName] = useState(profile?.full_name ?? '');
  const [pwd, setPwd] = useState('');
  const [pwd2, setPwd2] = useState('');
  const [busy, setBusy] = useState(false);

  async function saveName() {
    if (name.trim().length < 2) return toast.warning('Informe seu nome.');
    const { error } = await supabase.from('profiles').update({ full_name: name.trim() }).eq('id', profile!.id);
    if (error) return toast.error(error);
    toast.success('Nome atualizado.');
    refreshProfile();
  }
  async function savePwd() {
    if (pwd.length < 6) return toast.warning('A senha deve ter pelo menos 6 caracteres.');
    if (pwd !== pwd2) return toast.warning('As senhas não conferem.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pwd });
    setBusy(false);
    if (error) return toast.error(error);
    setPwd(''); setPwd2('');
    toast.success('Senha alterada.');
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card title="Dados pessoais">
        <div className="space-y-4">
          <Input label="Nome" value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="E-mail" value={profile?.email ?? ''} disabled />
          <Button onClick={saveName}>Salvar</Button>
        </div>
      </Card>
      <Card title="Alterar senha">
        <div className="space-y-4">
          <Input label="Nova senha" type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} autoComplete="new-password" />
          <Input label="Confirmar nova senha" type="password" value={pwd2} onChange={(e) => setPwd2(e.target.value)} autoComplete="new-password" />
          <Button onClick={savePwd} loading={busy}>Alterar senha</Button>
        </div>
      </Card>
    </div>
  );
}

const TABLE_LABELS: Record<string, string> = {
  profiles: 'Usuários', product_categories: 'Categorias', suppliers: 'Fornecedores', products: 'Produtos', purchases: 'Compras', sales: 'Vendas',
  fairs: 'Feiras', fair_expenses: 'Despesas de feira', recipes: 'Fichas técnicas', production_orders: 'Produção', waste_records: 'Desperdícios',
  financial_categories: 'Categorias financeiras', financial_transactions: 'Financeiro', invoices: 'Notas fiscais', employees: 'Funcionários',
  payroll_records: 'Folha', inventory_counts: 'Inventário',
};
const ACTION_LABELS: Record<string, { label: string; tone: 'green' | 'blue' | 'red' | 'gold' }> = {
  INSERT: { label: 'Criação', tone: 'green' }, UPDATE: { label: 'Alteração', tone: 'blue' }, DELETE: { label: 'Exclusão', tone: 'red' }, FECHAMENTO: { label: 'Fechamento', tone: 'gold' },
};

function AuditTab() {
  const [period, setPeriod] = useState(periodRange('semana'));
  const [table, setTable] = useState('');
  const [view, setView] = useState<AuditLog | null>(null);
  const logs = useFetch(async () => {
    const { from, to } = tsRange(period.start, period.end);
    let q = supabase.from('audit_logs').select('*').gte('created_at', from).lt('created_at', to).order('created_at', { ascending: false }).limit(1000);
    if (table) q = q.eq('table_name', table);
    return must(await q) as AuditLog[];
  }, [period.start, period.end, table]);

  const changes = (l: AuditLog) => {
    if (!l.old_data || !l.new_data) return [];
    return Object.keys(l.new_data).filter((k) => !['updated_at'].includes(k) && JSON.stringify(l.old_data![k]) !== JSON.stringify(l.new_data![k]));
  };

  return (
    <Card padded={false}>
      <div className="flex flex-col gap-3 border-b border-gray-100 p-4 lg:flex-row lg:items-center lg:justify-between">
        <PeriodFilter value={period} onChange={setPeriod} />
        <Select value={table} onChange={(e) => setTable(e.target.value)} placeholder="Todas as áreas" wrapClassName="lg:w-56"
          options={Object.entries(TABLE_LABELS).map(([value, label]) => ({ value, label }))} />
      </div>
      <DataTable rows={logs.data} loading={logs.loading} error={logs.error} rowKey={(l) => String(l.id)} onRowClick={setView} empty="Nenhuma operação registrada no período."
        columns={[
          { key: 'd', header: 'Data/hora', render: (l) => <span className="whitespace-nowrap text-xs">{fmtDateTime(l.created_at)}</span> },
          { key: 'u', header: 'Usuário', render: (l) => <span className="text-xs">{l.user_email ?? 'sistema'}</span> },
          { key: 't', header: 'Área', render: (l) => TABLE_LABELS[l.table_name] ?? l.table_name },
          { key: 'a', header: 'Ação', render: (l) => { const a = ACTION_LABELS[l.action] ?? { label: l.action, tone: 'blue' as const }; return <Badge tone={a.tone}>{a.label}</Badge>; } },
          { key: 'c', header: 'Campos alterados', hideOnMobile: true, render: (l) => <span className="text-xs text-gray-600">{changes(l).slice(0, 5).join(', ') || '—'}</span> },
          { key: 'v', header: '', align: 'right', render: () => <Eye className="ml-auto h-4 w-4 text-gray-400" /> },
        ]} />
      <Modal open={!!view} onClose={() => setView(null)} title="Detalhe da operação" subtitle={view ? `${fmtDateTime(view.created_at)} · ${view.user_email ?? 'sistema'}` : ''} size="lg">
        {view && (
          view.action === 'UPDATE' ? (
            <table className="w-full text-sm">
              <thead><tr className="bg-cream text-left text-xs uppercase text-forest-400"><th className="p-2">Campo</th><th className="p-2">Antes</th><th className="p-2">Depois</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {changes(view).map((k) => (
                  <tr key={k}><td className="p-2 font-medium">{k}</td><td className="break-all p-2 text-red-700">{JSON.stringify(view.old_data?.[k])}</td><td className="break-all p-2 text-emerald-700">{JSON.stringify(view.new_data?.[k])}</td></tr>
                ))}
              </tbody>
            </table>
          ) : (
            <pre className="max-h-[60vh] overflow-auto rounded-lg bg-gray-50 p-3 text-xs">{JSON.stringify(view.new_data ?? view.old_data, null, 2)}</pre>
          )
        )}
      </Modal>
    </Card>
  );
}
