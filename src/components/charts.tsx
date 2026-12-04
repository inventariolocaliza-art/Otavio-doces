import { brl } from '@/lib/format';

/**
 * Cores dos gráficos — sempre as do sistema.
 * Trio validado (incl. daltonismo): verde floresta × dourado × caramelo (ΔE ≥ 17 em todos os pares).
 * O dourado tem baixo contraste sozinho: os gráficos sempre mostram legenda com valores.
 */
export const BRAND_CHART = {
  forest: '#293B31',
  gold: '#C99E52',
  caramel: '#83622D',
  sage: '#7F9887',
  sand: '#E6C993',
  moss: '#56705F',
};
/** Ordem fixa para séries categóricas (nunca reciclada). */
export const CHART_COLORS = [BRAND_CHART.forest, BRAND_CHART.gold, BRAND_CHART.caramel, BRAND_CHART.sage, BRAND_CHART.sand, BRAND_CHART.moss];
export const COLOR_REVENUE = BRAND_CHART.forest;
export const COLOR_EXPENSE = BRAND_CHART.gold;
export const COLOR_PROFIT = BRAND_CHART.caramel;

/** Estilo comum dos eixos e grade (recessivos). */
export const AXIS_TICK = { fill: 'rgba(41,59,49,0.55)', fontSize: 11 };
export const GRID_STROKE = 'rgba(41,59,49,0.08)';

export function compactBRL(v: number): string {
  // sem espaços: o Recharts quebra rótulos de eixo em espaços
  const n = Number(v);
  const sign = n < 0 ? '−' : '';
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${sign}R$${(a / 1_000_000).toFixed(1).replace('.', ',')}mi`;
  if (a >= 1_000) return `${sign}R$${(a / 1_000).toFixed(1).replace('.', ',')}mil`;
  return `${sign}R$${Math.round(a)}`;
}

/** Gradiente vertical para áreas (cor → transparente). Use dentro de <defs>. */
export function AreaGradient({ id, color, from = 0.35 }: { id: string; color: string; from?: number }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor={color} stopOpacity={from} />
      <stop offset="100%" stopColor={color} stopOpacity={0} />
    </linearGradient>
  );
}

interface TooltipProps {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string; stroke?: string; fill?: string; payload?: Record<string, unknown> }[];
  label?: string | number;
  labelMap?: (v: string | number) => string;
  money?: boolean;
}

/** Tooltip escuro (verde floresta) com valores em dourado. */
export function ChartTooltip({ active, payload, label, labelMap, money = true }: TooltipProps) {
  if (!active || !payload?.length) return null;
  const title = label !== undefined ? (labelMap ? labelMap(label) : String(label)) : labelMap ? labelMap(String(payload[0]?.name ?? '')) : payload[0]?.name;
  return (
    <div className="min-w-[160px] rounded-2xl border border-white/10 bg-forest/95 px-3.5 py-2.5 text-xs text-white shadow-[0_12px_32px_rgba(41,59,49,0.35)] backdrop-blur">
      {title && <p className="mb-1.5 font-semibold text-gold">{title}</p>}
      {payload.map((p, i) => {
        const c = p.color && !p.color.startsWith('url(') ? p.color : p.stroke && !p.stroke.startsWith('url(') ? p.stroke : '#DDB875';
        return (
          <p key={i} className="flex items-center justify-between gap-4 py-0.5">
            <span className="flex items-center gap-2 text-white/75">
              <span className="h-2.5 w-2.5 rounded-full ring-2 ring-white/70" style={{ background: c }} />
              {label !== undefined ? p.name : ''}
            </span>
            <strong className="tabular-nums text-white">{money ? brl(p.value) : p.value}</strong>
          </p>
        );
      })}
    </div>
  );
}

/** Legenda em chips com o total de cada série (substitui a legenda padrão). */
export function LegendChips({ items }: { items: { label: string; color: string; value?: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/70 px-3 py-1 text-xs text-forest">
          {i.dashed ? (
            <span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} />
          ) : (
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: i.color }} />
          )}
          <span className="text-forest/70">{i.label}</span>
          {i.value && <strong className="tabular-nums">{i.value}</strong>}
        </span>
      ))}
    </div>
  );
}
