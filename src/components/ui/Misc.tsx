import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Loader2, Search, ChevronDown, Check, Paperclip, Lock } from 'lucide-react';
import { PERIOD_LABELS, periodRange, type Period, type PeriodKey } from '@/lib/periods';
import { ProductThumb } from './ProductThumb';

export function Spinner({ label = 'Carregando...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-6 text-sm text-gray-500">
      <Loader2 className="h-5 w-5 animate-spin text-gold-500" />
      {label}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="font-serif text-2xl font-semibold text-forest sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: {
  tabs: { value: T; label: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <div className="-mx-4 mb-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <div className="glass-pill inline-flex min-w-max gap-1 p-1">
        {tabs.map((t) => (
          <button
            key={t.value}
            onClick={() => onChange(t.value)}
            className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-sm font-semibold transition ${
              value === t.value ? 'bg-forest text-gold shadow' : 'text-forest/70 hover:text-forest'
            }`}
          >
            {t.label}
            {t.count !== undefined && t.count > 0 && (
              <span className={`rounded-full px-1.5 text-[10px] ${value === t.value ? 'bg-gold text-forest' : 'bg-red-100 text-red-700'}`}>{t.count}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Pesquisar...', className = '' }: {
  value: string; onChange: (v: string) => void; placeholder?: string; className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-lg border border-gray-300 bg-white pl-9 pr-3 text-sm focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/60"
      />
    </div>
  );
}

export function PeriodFilter({ value, onChange, options = ['hoje', 'semana', 'mes', 'mes_anterior', 'ano', 'personalizado'] }: {
  value: Period; onChange: (p: Period) => void; options?: PeriodKey[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="glass-pill inline-flex max-w-full gap-1 overflow-x-auto p-1">
        {options.map((k) => (
          <button
            key={k}
            onClick={() => onChange(periodRange(k, { start: value.start, end: value.end }))}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              value.key === k ? 'bg-forest text-gold shadow' : 'text-forest/70 hover:text-forest'
            }`}
          >
            {PERIOD_LABELS[k]}
          </button>
        ))}
      </div>
      {value.key === 'personalizado' && (
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={value.start}
            onChange={(e) => e.target.value && onChange({ ...value, start: e.target.value })}
            className="h-9 rounded-lg border border-gray-300 px-2 text-sm"
            aria-label="Data inicial"
          />
          <span className="text-xs text-gray-500">até</span>
          <input
            type="date"
            value={value.end}
            min={value.start}
            onChange={(e) => e.target.value && onChange({ ...value, end: e.target.value })}
            className="h-9 rounded-lg border border-gray-300 px-2 text-sm"
            aria-label="Data final"
          />
        </div>
      )}
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-forest-200 bg-white/60 px-6 py-14 text-center">
      {icon && <div className="mb-3 text-gold-500">{icon}</div>}
      <h3 className="font-serif text-lg font-semibold text-forest">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-gray-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Restricted({ message = 'Você não tem permissão para acessar este conteúdo.' }: { message?: string }) {
  return (
    <EmptyState
      icon={<Lock className="h-10 w-10" />}
      title="Acesso restrito"
      description={<>{message} Solicite liberação ao proprietário.</>}
    />
  );
}

export function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-900">{children}</span>
    </div>
  );
}

/** `image`: caminho da foto do produto (se a chave existir, a lista mostra miniaturas). */
export interface ComboOption { value: string; label: string; hint?: string; group?: string; image?: string | null }

/** Seleção com pesquisa (ideal para listas de produtos). */
export function Combobox({ label, value, onChange, options, placeholder = 'Selecione...', error, disabled, className = '' }: {
  label?: ReactNode; value: string; onChange: (v: string) => void; options: ComboOption[]; placeholder?: string;
  error?: string | null; disabled?: boolean; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (!s) return options.slice(0, 200);
    return options
      .filter((o) => o.label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(s))
      .slice(0, 200);
  }, [q, options]);

  return (
    <div className={`relative ${className}`} ref={ref}>
      {label && <span className="mb-1 block text-xs font-medium text-gray-700">{label}</span>}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm focus:outline-none focus:ring-2 focus:ring-gold/60 disabled:bg-gray-50 ${
          error ? 'border-red-400' : 'border-gray-300'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected && 'image' in selected && <ProductThumb path={selected.image} name={selected.label} size={26} className="rounded-md" />}
          <span className={`truncate ${selected ? 'text-gray-900' : 'text-gray-400'}`}>{selected?.label ?? placeholder}</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
      </button>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      {open && (
        <div className="absolute z-50 mt-1 w-full min-w-[240px] rounded-xl border border-gray-200 bg-white shadow-xl">
          <div className="border-b border-gray-100 p-2">
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Digite para pesquisar..."
              className="h-9 w-full rounded-md border border-gray-200 px-2 text-sm focus:border-gold focus:outline-none"
            />
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {filtered.length === 0 && <li className="px-3 py-2 text-sm text-gray-500">Nada encontrado.</li>}
            {filtered.map((o) => (
              <li key={o.value}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                    setQ('');
                  }}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-gold-50 ${o.value === value ? 'bg-gold-50' : ''}`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    {'image' in o && <ProductThumb path={o.image} name={o.label} size={36} />}
                    <span className="min-w-0">
                      <span className="block truncate text-gray-900">{o.label}</span>
                      {o.hint && <span className="block truncate text-xs text-gray-500">{o.hint}</span>}
                    </span>
                  </span>
                  {o.value === value && <Check className="h-4 w-4 shrink-0 text-forest" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function FilePicker({ label, accept, file, onFile, existing, hint }: {
  label: string; accept?: string; file: File | null; onFile: (f: File | null) => void; existing?: string | null; hint?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-gray-700">{label}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => ref.current?.click()}
          className="inline-flex h-10 items-center gap-2 rounded-lg border border-dashed border-forest-300 px-3 text-sm text-forest hover:bg-forest-50"
        >
          <Paperclip className="h-4 w-4" />
          {file ? 'Trocar arquivo' : 'Escolher arquivo'}
        </button>
        <span className="min-w-0 truncate text-xs text-gray-600">
          {file ? file.name : existing ? 'Arquivo já anexado' : 'Nenhum arquivo'}
        </span>
        {file && (
          <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => onFile(null)}>
            remover
          </button>
        )}
      </div>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
    </div>
  );
}
