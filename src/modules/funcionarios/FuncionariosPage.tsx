import { useEffect, useState } from 'react';
import { useUrlAction } from '@/hooks/useUrlAction';
import { Plus, Pencil, History, CheckCircle2, Ban, Paperclip, Upload, Users, Wallet, Lock } from 'lucide-react';
import { rpc, supabase, must } from '@/lib/supabase';
import type { Employee, PayrollRecord } from '@/lib/types';
import { CONTRACT_TYPES, EMPLOYEE_STATUS, PAYMENT_METHODS, PAYROLL_TYPES, label } from '@/lib/constants';
import { brl, fmtDate, fmtMonth, parseNum, todaySP, toInput } from '@/lib/format';
import { lastDayOfMonth } from '@/lib/periods';
import { openDoc, uploadDoc } from '@/lib/storage';
import { useFetch } from '@/hooks/useFetch';
import { useAuth } from '@/contexts/AuthContext';
import { useUI } from '@/contexts/UIContext';
import { Badge, Card, StatCard, StatusBadge } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, NumberInput, Select, Textarea } from '@/components/ui/Field';
import { DataTable } from '@/components/ui/DataTable';
import { FilePicker, PageHeader, Restricted, SearchInput, Tabs } from '@/components/ui/Misc';
import { Modal } from '@/components/ui/Modal';

type Tab = 'funcionarios' | 'folha' | 'relatorio';

export default function FuncionariosPage() {
  const { canPayroll } = useAuth();
  const [tab, setTab] = useState<Tab>('funcionarios');
  useUrlAction({ aba: (v) => setTab(v as Tab) });
  const employees = useFetch(async () => (canPayroll ? (must(await supabase.from('employees').select('*').order('name')) as Employee[]) : []), [canPayroll]);
  if (!canPayroll) return <Restricted message="Informações de funcionários e salários são confidenciais e restritas ao proprietário e usuários autorizados." />;

  return (
    <div>
      <PageHeader title="Funcionários" subtitle={<span className="flex items-center gap-1"><Lock className="h-3.5 w-3.5 text-gold-600" /> Área confidencial — acesso restrito</span>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'funcionarios', label: 'Funcionários' }, { value: 'folha', label: 'Folha de pagamento' }, { value: 'relatorio', label: 'Relatório mensal' }]} />
      {tab === 'funcionarios' && <EmployeesTab employees={employees.data ?? []} loading={employees.loading} reload={employees.reload} />}
      {tab === 'folha' && <PayrollTab employees={employees.data ?? []} />}
      {tab === 'relatorio' && <ReportTab />}
    </div>
  );
}

function EmployeesTab({ employees, loading, reload }: { employees: Employee[]; loading: boolean; reload: () => void }) {
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<Employee | null>(null);
  const [open, setOpen] = useState(false);
  const [hist, setHist] = useState<Employee | null>(null);
  const active = employees.filter((e) => e.status !== 'desligado');
  const rows = employees.filter((e) => !search || e.name.toLowerCase().includes(search.toLowerCase()));
  return (
    <>
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatCard label="Funcionários ativos" value={active.length} icon={Users} tone="forest" />
        <StatCard label="Folha base mensal (salários)" value={brl(active.reduce((s, e) => s + Number(e.salary), 0))} icon={Wallet} highlight />
      </div>
      <Card padded={false}>
        <div className="flex flex-col gap-3 border-b border-gray-100 p-4 sm:flex-row sm:justify-between">
          <SearchInput value={search} onChange={setSearch} className="sm:max-w-xs sm:flex-1" />
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => { setEdit(null); setOpen(true); }}>Novo funcionário</Button>
        </div>
        <DataTable rows={rows} loading={loading} rowKey={(e) => e.id} empty="Nenhum funcionário cadastrado." rowClassName={(e) => (e.status === 'desligado' ? 'opacity-50' : '')}
          columns={[
            { key: 'n', header: 'Nome', render: (e) => <div><p className="font-medium">{e.name}</p><p className="text-xs text-gray-500">{e.role_title ?? '—'}</p></div> },
            { key: 't', header: 'Contratação', hideOnMobile: true, render: (e) => label(CONTRACT_TYPES, e.contract_type) },
            { key: 'a', header: 'Admissão', hideOnMobile: true, render: (e) => fmtDate(e.admission_date) },
            { key: 's', header: 'Salário', align: 'right', render: (e) => brl(e.salary) },
            { key: 'st', header: 'Situação', render: (e) => <StatusBadge status={e.status} /> },
            {
              key: 'x', header: '', align: 'right',
              render: (e) => (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="subtle" icon={<History className="h-3.5 w-3.5" />} onClick={() => setHist(e)}>Pagamentos</Button>
                  <Button size="icon" variant="ghost" onClick={() => { setEdit(e); setOpen(true); }} title="Editar"><Pencil className="h-4 w-4" /></Button>
                </div>
              ),
            },
          ]} />
      </Card>
      <EmployeeForm open={open} employee={edit} onClose={() => setOpen(false)} onSaved={reload} />
      <EmployeeHistory employee={hist} onClose={() => setHist(null)} />
    </>
  );
}

function EmployeeForm({ open, employee, onClose, onSaved }: { open: boolean; employee: Employee | null; onClose: () => void; onSaved: () => void }) {
  const { toast } = useUI();
  const empty = { name: '', role_title: '', admission_date: '', termination_date: '', salary: '', contract_type: 'clt', status: 'ativo', document: '', phone: '', email: '', pix_key: '', notes: '' };
  const [f, setF] = useState(empty);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    setF(employee ? {
      name: employee.name, role_title: employee.role_title ?? '', admission_date: employee.admission_date ?? '', termination_date: employee.termination_date ?? '',
      salary: toInput(employee.salary, 2), contract_type: employee.contract_type, status: employee.status, document: employee.document ?? '', phone: employee.phone ?? '',
      email: employee.email ?? '', pix_key: employee.pix_key ?? '', notes: employee.notes ?? '',
    } : empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, employee]);

  async function save() {
    if (f.name.trim().length < 2) return setErr('Informe o nome.');
    const salary = f.salary === '' ? 0 : parseNum(f.salary);
    if (Number.isNaN(salary) || salary < 0) return setErr('Salário inválido.');
    if (f.status === 'desligado' && !f.termination_date) return setErr('Informe a data de desligamento.');
    setBusy(true);
    const payload = {
      name: f.name.trim(), role_title: f.role_title.trim() || null, admission_date: f.admission_date || null, termination_date: f.termination_date || null,
      salary, contract_type: f.contract_type, status: f.status, document: f.document.replace(/\D/g, '') || null, phone: f.phone.trim() || null,
      email: f.email.trim() || null, pix_key: f.pix_key.trim() || null, notes: f.notes.trim() || null,
    };
    const { error } = employee ? await supabase.from('employees').update(payload).eq('id', employee.id) : await supabase.from('employees').insert(payload);
    setBusy(false);
    if (error) return toast.error(error);
    toast.success('Funcionário salvo.');
    onSaved();
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={employee ? 'Editar funcionário' : 'Novo funcionário'} size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Nome *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
        <Input label="Cargo" value={f.role_title} onChange={(e) => setF({ ...f, role_title: e.target.value })} />
        <Input label="Data de admissão" type="date" value={f.admission_date} onChange={(e) => setF({ ...f, admission_date: e.target.value })} />
        <NumberInput label="Salário (R$)" value={f.salary} onChange={(e) => setF({ ...f, salary: e.target.value })} />
        <Select label="Tipo de contratação" value={f.contract_type} onChange={(e) => setF({ ...f, contract_type: e.target.value })} options={CONTRACT_TYPES} />
        <Select label="Situação" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={EMPLOYEE_STATUS} />
        {f.status === 'desligado' && <Input label="Data de desligamento *" type="date" value={f.termination_date} onChange={(e) => setF({ ...f, termination_date: e.target.value })} />}
        <Input label="CPF" value={f.document} onChange={(e) => setF({ ...f, document: e.target.value })} />
        <Input label="Telefone" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <Input label="E-mail" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Input label="Chave Pix" value={f.pix_key} onChange={(e) => setF({ ...f, pix_key: e.target.value })} />
        <Textarea label="Observações" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} wrapClassName="sm:col-span-2" />
      </div>
      {err && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
    </Modal>
  );
}

function EmployeeHistory({ employee, onClose }: { employee: Employee | null; onClose: () => void }) {
  const recs = useFetch(async () => employee ? must(await supabase.from('payroll_records').select('*').eq('employee_id', employee.id).order('reference_month', { ascending: false }).order('created_at', { ascending: false })) as PayrollRecord[] : [], [employee?.id]);
  return (
    <Modal open={!!employee} onClose={onClose} title={`Histórico de pagamentos — ${employee?.name ?? ''}`} size="lg">
      <DataTable rows={recs.data} loading={recs.loading} rowKey={(r) => r.id} empty="Nenhum registro."
        rowClassName={(r) => (r.status === 'cancelado' ? 'opacity-40' : '')}
        columns={[
          { key: 'm', header: 'Referência', render: (r) => fmtMonth(r.reference_month) },
          { key: 't', header: 'Tipo', render: (r) => label(PAYROLL_TYPES, r.type) },
          { key: 'v', header: 'Valor', align: 'right', render: (r) => <span className={r.type === 'desconto' ? 'text-red-600' : ''}>{r.type === 'desconto' ? '− ' : ''}{brl(r.amount)}</span> },
          { key: 'p', header: 'Pagamento', render: (r) => fmtDate(r.payment_date) },
          { key: 's', header: 'Situação', render: (r) => <StatusBadge status={r.status} /> },
        ]} />
    </Modal>
  );
}

function PayrollTab({ employees }: { employees: Employee[] }) {
  const { toast, confirm } = useUI();
  const [month, setMonth] = useState(todaySP().slice(0, 7));
  const [open, setOpen] = useState(false);
  const [paying, setPaying] = useState<PayrollRecord | null>(null);
  const first = `${month}-01`;
  const recs = useFetch(async () => must(await supabase.from('payroll_records').select('*, employees(name)').eq('reference_month', first).order('created_at')) as PayrollRecord[], [first]);
  const valid = (recs.data ?? []).filter((r) => r.status !== 'cancelado');
  const gross = valid.filter((r) => r.type !== 'desconto').reduce((s, r) => s + Number(r.amount), 0);
  const disc = valid.filter((r) => r.type === 'desconto').reduce((s, r) => s + Number(r.amount), 0);
  const paid = valid.filter((r) => r.type !== 'desconto' && r.status === 'pago').reduce((s, r) => s + Number(r.amount), 0);

  async function cancel(r: PayrollRecord) {
    const why = await confirm({ title: 'Cancelar registro', message: `${label(PAYROLL_TYPES, r.type)} de ${r.employees?.name} — ${brl(r.amount)}. A despesa vinculada no financeiro também será cancelada.`,
      reason: { label: 'Motivo', required: true }, danger: true, confirmLabel: 'Cancelar registro' });
    if (why === null) return;
    try { await rpc('payroll_cancel', { p_id: r.id, p_reason: why }); toast.success('Registro cancelado.'); recs.reload(); } catch (e) { toast.error(e); }
  }
  async function attach(r: PayrollRecord, file: File) {
    try { const path = await uploadDoc('folha', file); await rpc('payroll_set_receipt', { p_id: r.id, p_path: path }); toast.success('Comprovante anexado.'); recs.reload(); } catch (e) { toast.error(e); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} wrapClassName="sm:w-48" aria-label="Mês de referência" />
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)} disabled={!employees.length}>Novo lançamento</Button>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total bruto" value={brl(gross)} tone="forest" />
        <StatCard label="Descontos" value={brl(disc)} tone="red" />
        <StatCard label="Pago" value={brl(paid)} tone="green" />
        <StatCard label="A pagar" value={brl(gross - paid)} highlight />
      </div>
      <Card padded={false} title={`Folha de ${fmtMonth(first)}`}>
        <DataTable rows={recs.data} loading={recs.loading} rowKey={(r) => r.id} empty="Nenhum lançamento neste mês." rowClassName={(r) => (r.status === 'cancelado' ? 'opacity-40' : '')}
          columns={[
            { key: 'e', header: 'Funcionário', render: (r) => <span className="font-medium">{r.employees?.name}</span> },
            { key: 't', header: 'Tipo', render: (r) => <div>{label(PAYROLL_TYPES, r.type)}{r.description && <p className="text-xs text-gray-500">{r.description}</p>}</div> },
            { key: 'v', header: 'Valor', align: 'right', render: (r) => <span className={`font-semibold ${r.type === 'desconto' ? 'text-red-600' : ''}`}>{r.type === 'desconto' ? '− ' : ''}{brl(r.amount)}</span> },
            { key: 'p', header: 'Pagamento', hideOnMobile: true, render: (r) => r.payment_date ? `${fmtDate(r.payment_date)} · ${label(PAYMENT_METHODS, r.payment_method)}` : '—' },
            { key: 's', header: 'Situação', render: (r) => <StatusBadge status={r.status} /> },
            {
              key: 'a', header: '', align: 'right',
              render: (r) => (
                <div className="flex justify-end gap-1">
                  {r.status === 'pendente' && <Button size="sm" variant="subtle" icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => setPaying(r)}>Pagar</Button>}
                  {r.receipt_path ? <Button size="icon" variant="ghost" title="Comprovante" onClick={() => openDoc(r.receipt_path!).catch(toast.error)}><Paperclip className="h-4 w-4" /></Button>
                    : r.status !== 'cancelado' && (
                      <label className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-forest hover:bg-forest-50" title="Anexar comprovante">
                        <Upload className="h-4 w-4" /><input type="file" className="hidden" accept=".pdf,image/*" onChange={(e) => e.target.files?.[0] && attach(r, e.target.files[0])} />
                      </label>
                    )}
                  {r.status !== 'cancelado' && <Button size="icon" variant="ghost" title="Cancelar" onClick={() => cancel(r)}><Ban className="h-4 w-4 text-red-500" /></Button>}
                </div>
              ),
            },
          ]} />
      </Card>
      <PayrollForm open={open} onClose={() => setOpen(false)} employees={employees} month={first} onSaved={recs.reload} />
      <PayModal rec={paying} onClose={() => setPaying(null)} onDone={recs.reload} />
    </div>
  );
}

function PayrollForm({ open, onClose, employees, month, onSaved }: { open: boolean; onClose: () => void; employees: Employee[]; month: string; onSaved: () => void }) {
  const { toast } = useUI();
  const [f, setF] = useState({ employee_id: '', type: 'salario', reference_month: month.slice(0, 7), amount: '', description: '', status: 'pago', payment_date: todaySP(), payment_method: 'pix', notes: '' });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) { setFile(null); setF({ employee_id: '', type: 'salario', reference_month: month.slice(0, 7), amount: '', description: '', status: 'pago', payment_date: todaySP(), payment_method: 'pix', notes: '' }); }
  }, [open, month]);
  const emp = employees.find((e) => e.id === f.employee_id);

  async function save() {
    const amount = parseNum(f.amount);
    if (!f.employee_id) return toast.warning('Selecione o funcionário.');
    if (Number.isNaN(amount) || amount <= 0) return toast.warning('Informe o valor.');
    if (f.type !== 'desconto' && f.status === 'pago' && !f.payment_date) return toast.warning('Informe a data do pagamento.');
    setBusy(true);
    try {
      const receipt_path = file ? await uploadDoc('folha', file) : '';
      await rpc('payroll_register', { p: { ...f, amount, reference_month: `${f.reference_month}-01`, receipt_path, payment_date: f.status === 'pago' ? f.payment_date : '', due_date: lastDayOfMonth(`${f.reference_month}-01`) } });
      toast.success(f.type === 'desconto' ? 'Desconto registrado.' : 'Lançamento registrado e enviado ao financeiro (confidencial).');
      onSaved();
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} title="Lançamento de folha" size="lg"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Registrar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Funcionário *" value={f.employee_id} placeholder="Selecione..." onChange={(e) => {
          const em = employees.find((x) => x.id === e.target.value);
          setF({ ...f, employee_id: e.target.value, amount: f.type === 'salario' && em ? toInput(em.salary, 2) : f.amount });
        }} options={employees.filter((e) => e.status !== 'desligado').map((e) => ({ value: e.id, label: e.name }))} />
        <Select label="Tipo *" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, amount: e.target.value === 'salario' && emp ? toInput(emp.salary, 2) : f.amount })} options={PAYROLL_TYPES} />
        <Input label="Mês de referência *" type="month" value={f.reference_month} onChange={(e) => setF({ ...f, reference_month: e.target.value })} />
        <NumberInput label="Valor (R$) *" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <Input label="Descrição" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} wrapClassName="sm:col-span-2" />
        {f.type !== 'desconto' ? (
          <>
            <Select label="Situação" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} options={[{ value: 'pago', label: 'Pago' }, { value: 'pendente', label: 'A pagar' }]} />
            {f.status === 'pago' && <Input label="Data do pagamento *" type="date" value={f.payment_date} onChange={(e) => setF({ ...f, payment_date: e.target.value })} />}
            <Select label="Forma de pagamento" value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })} options={PAYMENT_METHODS} />
            <div className="sm:col-span-2"><FilePicker label="Comprovante" accept=".pdf,image/*" file={file} onFile={setFile} /></div>
          </>
        ) : (
          <p className="rounded-lg bg-cream p-3 text-xs text-gray-600 sm:col-span-2">Descontos reduzem o valor líquido do funcionário e não geram saída de caixa.</p>
        )}
      </div>
      <p className="mt-3 flex items-center gap-1 text-xs text-gray-500"><Badge tone="gold"><Lock className="h-3 w-3" />confidencial</Badge> visível apenas para quem tem acesso à folha.</p>
    </Modal>
  );
}

function PayModal({ rec, onClose, onDone }: { rec: PayrollRecord | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useUI();
  const [date, setDate] = useState(todaySP());
  const [method, setMethod] = useState('pix');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (rec) { setDate(todaySP()); setMethod(rec.payment_method ?? 'pix'); } }, [rec]);
  if (!rec) return null;
  async function submit() {
    setBusy(true);
    try { await rpc('payroll_pay', { p_id: rec!.id, p_date: date, p_method: method }); toast.success('Pagamento registrado.'); onDone(); onClose(); }
    catch (e) { toast.error(e); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="Registrar pagamento" subtitle={`${rec.employees?.name} · ${label(PAYROLL_TYPES, rec.type)}`} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={submit} loading={busy}>Confirmar</Button></>}>
      <div className="space-y-4">
        <p className="text-center font-serif text-3xl text-forest">{brl(rec.amount)}</p>
        <Input label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Select label="Forma de pagamento" value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS} />
      </div>
    </Modal>
  );
}

interface PayRow { employee_id: string; employee_name: string; role_title: string | null; gross: number; discounts: number; net: number; paid: number; pending: number }
function ReportTab() {
  const [month, setMonth] = useState(todaySP().slice(0, 7));
  const first = `${month}-01`;
  const data = useFetch(() => rpc<PayRow[]>('rpt_payroll', { p_start: first, p_end: lastDayOfMonth(first) }), [first]);
  const rows = data.data ?? [];
  const sum = (k: keyof PayRow) => rows.reduce((s, r) => s + Number(r[k]), 0);
  return (
    <div className="space-y-4">
      <Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} wrapClassName="w-48" aria-label="Mês" />
      <Card padded={false} title={`Despesas com funcionários — ${fmtMonth(first)}`} subtitle="Exportação em PDF/Excel disponível em Relatórios → Folha de pagamento">
        <DataTable rows={rows} loading={data.loading} error={data.error} rowKey={(r) => r.employee_id} empty="Sem lançamentos no mês."
          columns={[
            { key: 'n', header: 'Funcionário', render: (r) => <div><p className="font-medium">{r.employee_name}</p><p className="text-xs text-gray-500">{r.role_title ?? ''}</p></div> },
            { key: 'g', header: 'Bruto', align: 'right', render: (r) => brl(r.gross) },
            { key: 'd', header: 'Descontos', align: 'right', render: (r) => <span className="text-red-600">{brl(r.discounts)}</span> },
            { key: 'l', header: 'Líquido', align: 'right', render: (r) => <strong>{brl(r.net)}</strong> },
            { key: 'p', header: 'Pago', align: 'right', hideOnMobile: true, render: (r) => brl(r.paid) },
            { key: 'pe', header: 'A pagar', align: 'right', hideOnMobile: true, render: (r) => brl(r.pending) },
          ]}
          footer={<tr><td className="px-4 py-2">Total</td><td className="px-4 py-2 text-right">{brl(sum('gross'))}</td><td className="px-4 py-2 text-right">{brl(sum('discounts'))}</td>
            <td className="px-4 py-2 text-right">{brl(sum('net'))}</td><td className="hidden px-4 py-2 text-right md:table-cell">{brl(sum('paid'))}</td><td className="hidden px-4 py-2 text-right md:table-cell">{brl(sum('pending'))}</td></tr>} />
      </Card>
    </div>
  );
}
