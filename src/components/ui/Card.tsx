import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { STATUS_TONES, type Tone } from '@/lib/constants';

export function Card({ children, className = '', title, actions, subtitle, padded = true }: {
  children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode; subtitle?: ReactNode; padded?: boolean;
}) {
  return (
    <section className={`glass ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-forest/10 px-5 py-4">
          <div className="min-w-0">
            {title && <h3 className="text-base font-semibold text-forest">{title}</h3>}
            {subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

// Cor do ícone (o chip é sempre de vidro; a cor só sinaliza o assunto)
const statTones = {
  forest: 'text-forest',
  gold: 'text-gold-600',
  green: 'text-forest',
  red: 'text-red-600',
  amber: 'text-gold-700',
  blue: 'text-forest-500',
};

export function StatCard({ label, value, icon: Icon, tone = 'gold', hint, highlight, onClick }: {
  label: string; value: ReactNode; icon?: LucideIcon; tone?: keyof typeof statTones; hint?: ReactNode; highlight?: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`group relative p-5 transition ${highlight ? 'glass-dark' : 'glass'} ${onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:shadow-[0_12px_40px_rgba(41,59,49,0.16)]' : ''}`}
    >
      <div className="relative flex items-start justify-between gap-3">
        <p className={`min-w-0 text-sm font-semibold leading-snug ${highlight ? 'text-white' : 'text-forest'}`}>{label}</p>
        {Icon && (
          <span className={`hidden sm:flex ${highlight ? 'h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-gold' : `glass-chip ${statTones[tone]}`}`}>
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <p className={`relative mt-3 whitespace-nowrap text-xl font-bold leading-none tracking-tight tabular-nums sm:text-[28px] ${highlight ? 'text-gold' : 'text-forest'}`}>{value}</p>
      {hint && <div className={`relative mt-3 text-xs ${highlight ? 'text-white/70' : 'text-gray-500'}`}>{hint}</div>}
    </div>
  );
}

const badgeTones: Record<Tone, string> = {
  neutral: 'bg-gray-100 text-gray-700',
  gray: 'bg-gray-100 text-gray-600',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  gold: 'bg-gold-100 text-gold-700 ring-gold-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
};

export function Badge({ children, tone = 'neutral', className = '' }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-transparent ${badgeTones[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS_TONES[status] ?? { label: status, tone: 'neutral' as Tone };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
