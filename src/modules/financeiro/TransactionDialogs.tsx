import { useEffect, useState } from 'react';
import { rpc, supabase } from '@/lib/supabase';
import type { FinancialCategory, FinancialTransaction } from '@/lib/types';
import { PAYMENT_METHODS } from '@/lib/constants';
import { brl, parseNum, todaySP, toInput } from '@/lib/format';
import { uploadDoc } from '@/lib/storage';
import { useUI } from '@/contexts/UIContext';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Checkbox, Input, NumberInput, Select, Textarea } from '@/components/ui/Field';
import { FilePicker } from '@/components/ui/Misc';

export function TransactionForm({ open, onClose, onSaved, categories, tx, defaultType = 'despesa' }: {
  open: boolean; onClose: () => void; onSaved: () => void; categories: FinancialCategory[]; tx?: FinancialTransaction | null;
  defaultType?: 'receita' | 'despesa';
}) {
  const { toast } = useUI();
  const [f, setF] = useState({
    type: defaultType as 'receita' | 'despesa', category_id: '', description: '', amount: '', competence_date: todaySP(), due_date: todaySP(),
    paid: false, paid_at: todaySP(), payment_method: 'pix', counterparty: '', notes: '',
  });
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const editing = !!tx;
  const system = editing && tx!.source_type !== 'manual';

  useEffect(() => {
    if (!open) return;
    setErrors({}); setFile(null);
    if (tx) {
      setF({
        type: tx.type, category_id: tx.category_id, description: tx.description, amount: toInput(tx.amount, 2), competence_date: tx.competence_date,
        due_date: tx.due_date ?? tx.competence_date, paid: tx.status === 'pago', paid_at: tx.paid_at ?? todaySP(), payment_method: tx.payment_method ?? 'pix',
        counterparty: tx.counterparty ?? '', notes: tx.notes ?? '',
      });
    } else {
      setF({ type: defaultType, category_id: '', description: '', amount: '', competence_date: todaySP(), due_date: todaySP(), paid: false, paid_at: todaySP(), payment_method: 'pix', counterparty: '', notes: '' });
    }
  }, [open, tx, defaultType]);

  const cats = categories.filter((c) => c.type === f.type && (c.active || c.id === f.category_id));

  async function save() {
    const e: Record<string, string> = {};
    const amount = parseNum(f.amount);
    if (!f.category_id) e.category_id = 'Selecione a categoria.';
    if (f.description.trim().length < 2) e.description = 'Descreva o lançamento.';
    if (Number.isNaN(amount) || amount <= 0) e.amount = 'Informe um valor maior que zero.';
    if (!f.competence_date) e.competence_date = 'Informe a data.';
    if (f.paid && !f.paid_at) e.paid_at = 'Informe a data do pagamento.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const attachment_path = file ? await uploadDoc('financeiro', file) : tx?.attachment_path ?? null;
      if (editing) {
        const patch: Record<string, unknown> = {
          category_id: f.category_id, description: f.description.trim(), due_date: f.due_date || null, counterparty: f.counterparty.trim() || null,
          notes: f.notes.trim() || null, attachment_path, payment_method: f.payment_method,
        };
        if (!system) Object.assign(patch, { amount, competence_date: f.competence_date });
        const { error } = await supabase.from('financial_transactions').update(patch).eq('id', tx!.id);
        if (error) throw error;
        if (f.paid && tx!.status === 'pendente') await rpc('fin_settle', { p_id: tx!.id, p_paid_at: f.paid_at, p_method: f.payment_method });
      } else {
        const { error } = await supabase.from('financial_transactions').insert({
          type: f.type, category_id: f.category_id, description: f.description.trim(), amount, competence_date: f.competence_date,
          due_date: f.due_date || f.competence_date, status: f.paid ? 'pago' : 'pendente', paid_at: f.paid ? f.paid_at : null,
          payment_method: f.payment_method, counterparty: f.counterparty.trim() || null, notes: f.notes.trim() || null, attachment_path,
        });
        if (error) throw error;
      }
      toast.success('Lançamento salvo.');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Editar lançamento' : 'Novo lançamento'} size="lg"
      subtitle={system ? 'Lançamento gerado automaticamente: o valor só pode ser corrigido no módulo de origem.' : 'Todas as alterações ficam registradas na auditoria.'}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={busy}>Salvar</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {!editing && (
          <div className="grid grid-cols-2 gap-2 sm:col-span-2">
            {(['receita', 'despesa'] as const).map((t) => (
              <button key={t} onClick={() => setF({ ...f, type: t, category_id: '' })}
                className={`rounded-xl border p-3 text-sm font-medium ${f.type === t ? (t === 'receita' ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-red-500 bg-red-50 text-red-700') : 'border-gray-200 text-gray-600'}`}>
                {t === 'receita' ? 'Receita (entrada)' : 'Despesa (saída)'}
              </button>
            ))}
          </div>
        )}
        <Select label="Categoria *" value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })} placeholder="Selecione..."
          options={cats.map((c) => ({ value: c.id, label: c.name }))} error={errors.category_id} />
        <NumberInput label="Valor (R$) *" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} disabled={system} error={errors.amount} />
        <Input label="Descrição *" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} error={errors.description} wrapClassName="sm:col-span-2" />
        <Input label="Data de competência *" type="date" value={f.competence_date} onChange={(e) => setF({ ...f, competence_date: e.target.value })} disabled={system}
          hint="Mês a que a receita/despesa pertence." error={errors.competence_date} />
        <Input label="Vencimento" type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
        <Input label={f.type === 'receita' ? 'Cliente / pagador' : 'Fornecedor / favorecido'} value={f.counterparty} onChange={(e) => setF({ ...f, counterparty: e.target.value })} />
        <Select label="Forma de pagamento" value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })} options={PAYMENT_METHODS} />
        {(!editing || tx!.status === 'pendente') && (
          <div className="flex items-end pb-2"><Checkbox label={f.type === 'receita' ? 'Já foi recebido' : 'Já foi pago'} checked={f.paid} onChange={(v) => setF({ ...f, paid: v })} /></div>
        )}
        {f.paid && (!editing || tx!.status === 'pendente') && <Input label="Data do pagamento *" type="date" value={f.paid_at} onChange={(e) => setF({ ...f, paid_at: e.target.value })} error={errors.paid_at} />}
        <Textarea label="Observações" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} rows={2} wrapClassName="sm:col-span-2" />
        <div className="sm:col-span-2"><FilePicker label="Comprovante" accept=".pdf,image/*" file={file} onFile={setFile} existing={tx?.attachment_path} /></div>
      </div>
    </Modal>
  );
}

export function SettleModal({ tx, onClose, onDone }: { tx: FinancialTransaction | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useUI();
  const [date, setDate] = useState(todaySP());
  const [method, setMethod] = useState('pix');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (tx) { setDate(todaySP()); setMethod(tx.payment_method ?? 'pix'); } }, [tx]);
  if (!tx) return null;
  async function submit() {
    setBusy(true);
    try {
      await rpc('fin_settle', { p_id: tx!.id, p_paid_at: date, p_method: method });
      toast.success(tx!.type === 'receita' ? 'Recebimento registrado.' : 'Pagamento registrado.');
      onDone();
      onClose();
    } catch (e) { toast.error(e); } finally { setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={tx.type === 'receita' ? 'Registrar recebimento' : 'Registrar pagamento'} subtitle={tx.description} size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={submit} loading={busy}>Confirmar</Button></>}>
      <div className="space-y-4">
        <p className="text-center font-serif text-3xl text-forest">{brl(tx.amount)}</p>
        <Input label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Select label="Forma de pagamento" value={method} onChange={(e) => setMethod(e.target.value)} options={PAYMENT_METHODS} />
      </div>
    </Modal>
  );
}
