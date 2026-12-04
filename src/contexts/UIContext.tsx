import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Textarea } from '@/components/ui/Field';
import { friendlyError, isStockError } from '@/lib/errors';
import { useAuth } from './AuthContext';

type ToastKind = 'success' | 'error' | 'info' | 'warning';
interface Toast { id: number; kind: ToastKind; message: string }

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Solicita um motivo (texto) antes de confirmar */
  reason?: { label: string; required?: boolean; placeholder?: string };
}

interface UIState {
  toast: { success: (m: string) => void; error: (e: unknown) => void; info: (m: string) => void; warning: (m: string) => void };
  /** Abre um diálogo de confirmação. Retorna null se cancelado, ou o motivo informado ('' se não houver). */
  confirm: (o: ConfirmOptions) => Promise<string | null>;
  /**
   * Executa uma operação que movimenta estoque. Se faltar estoque e o usuário tiver
   * autorização, pergunta se deseja autorizar o estoque negativo e repete a operação.
   */
  withStock: <T>(op: (allowNegative: boolean) => Promise<T>) => Promise<T | undefined>;
}

const UIContext = createContext<UIState | null>(null);

export function UIProvider({ children }: { children: ReactNode }) {
  const { canAllowNegative } = useAuth();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dialog, setDialog] = useState<(ConfirmOptions & { open: boolean }) | null>(null);
  const [reasonText, setReasonText] = useState('');
  const resolver = useRef<((v: string | null) => void) | null>(null);
  const seq = useRef(0);

  const push = useCallback((kind: ToastKind, message: string) => {
    const id = ++seq.current;
    setToasts((t) => [...t, { id, kind, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 4000);
  }, []);

  const toast = {
    success: (m: string) => push('success', m),
    error: (e: unknown) => push('error', friendlyError(e)),
    info: (m: string) => push('info', m),
    warning: (m: string) => push('warning', m),
  };

  const confirm = useCallback((o: ConfirmOptions) => {
    setReasonText('');
    setDialog({ ...o, open: true });
    return new Promise<string | null>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (v: string | null) => {
    resolver.current?.(v);
    resolver.current = null;
    setDialog(null);
  };

  const withStock = useCallback(async <T,>(op: (allowNegative: boolean) => Promise<T>) => {
    try {
      return await op(false);
    } catch (e) {
      if (!isStockError(e)) throw e;
      if (!canAllowNegative) {
        throw new Error(friendlyError(e) + ' Peça ao proprietário autorização para estoque negativo.');
      }
      const ok = await confirm({
        title: 'Estoque insuficiente',
        message: (
          <div className="space-y-2">
            <p>{friendlyError(e)}</p>
            <p className="font-medium text-forest">Deseja autorizar expressamente que o estoque fique negativo?</p>
            <p className="text-xs text-gray-500">A autorização ficará registrada no histórico de auditoria.</p>
          </div>
        ),
        confirmLabel: 'Autorizar estoque negativo',
        danger: true,
      });
      if (ok === null) return undefined;
      return await op(true);
    }
  }, [canAllowNegative, confirm]);

  const reasonMissing = !!dialog?.reason?.required && reasonText.trim() === '';

  return (
    <UIContext.Provider value={{ toast, confirm, withStock }}>
      {children}

      {/* Diálogo de confirmação */}
      <Modal
        open={!!dialog?.open}
        onClose={() => close(null)}
        title={dialog?.title ?? ''}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => close(null)}>{dialog?.cancelLabel ?? 'Voltar'}</Button>
            <Button
              variant={dialog?.danger ? 'danger' : 'primary'}
              disabled={reasonMissing}
              onClick={() => close(reasonText.trim())}
            >
              {dialog?.confirmLabel ?? 'Confirmar'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-sm text-gray-700">
          {typeof dialog?.message === 'string' ? <p>{dialog.message}</p> : dialog?.message}
          {dialog?.reason && (
            <Textarea
              label={dialog.reason.label + (dialog.reason.required ? ' *' : '')}
              value={reasonText}
              placeholder={dialog.reason.placeholder}
              onChange={(e) => setReasonText(e.target.value)}
              rows={3}
              autoFocus
            />
          )}
        </div>
      </Modal>

      {/* Notificações */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-3.5 shadow-lg animate-in ${
              t.kind === 'success' ? 'border-emerald-200' : t.kind === 'error' ? 'border-red-200' : t.kind === 'warning' ? 'border-amber-200' : 'border-gray-200'
            }`}
            role="status"
          >
            {t.kind === 'success' && <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />}
            {t.kind === 'error' && <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />}
            {t.kind === 'warning' && <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />}
            {t.kind === 'info' && <Info className="mt-0.5 h-5 w-5 shrink-0 text-forest" />}
            <p className="flex-1 text-sm text-gray-800">{t.message}</p>
            <button className="text-gray-400 hover:text-gray-600" onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Fechar">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </UIContext.Provider>
  );
}

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI deve ser usado dentro de UIProvider');
  return ctx;
}
