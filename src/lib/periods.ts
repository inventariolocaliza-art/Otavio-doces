import { addDays, todaySP } from './format';

export type PeriodKey = 'hoje' | 'semana' | 'mes' | 'mes_anterior' | 'ano' | 'personalizado';
export interface Period { key: PeriodKey; start: string; end: string }

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  hoje: 'Hoje',
  semana: 'Semana',
  mes: 'Mês',
  mes_anterior: 'Mês anterior',
  ano: 'Ano',
  personalizado: 'Personalizado',
};

export function lastDayOfMonth(anyDayInMonth: string): string {
  const [y, m] = anyDayInMonth.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export function periodRange(key: PeriodKey, custom?: { start: string; end: string }): Period {
  const today = todaySP();
  const [y, m] = today.split('-').map(Number);
  const mm = String(m).padStart(2, '0');
  switch (key) {
    case 'hoje':
      return { key, start: today, end: today };
    case 'semana': {
      const dow = new Date(today + 'T12:00:00Z').getUTCDay();
      const start = addDays(today, -((dow + 6) % 7)); // segunda-feira
      return { key, start, end: addDays(start, 6) };
    }
    case 'mes': {
      const start = `${y}-${mm}-01`;
      return { key, start, end: lastDayOfMonth(start) };
    }
    case 'mes_anterior': {
      const py = m === 1 ? y - 1 : y;
      const pm = String(m === 1 ? 12 : m - 1).padStart(2, '0');
      const start = `${py}-${pm}-01`;
      return { key, start, end: lastDayOfMonth(start) };
    }
    case 'ano':
      return { key, start: `${y}-01-01`, end: `${y}-12-31` };
    default:
      return { key: 'personalizado', start: custom?.start || today, end: custom?.end || today };
  }
}

/** Últimos n meses (inclui o atual) */
export function lastMonths(n: number): { start: string; end: string } {
  const today = todaySP();
  const [y, m] = today.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - n, 1)).toISOString().slice(0, 10);
  return { start, end: lastDayOfMonth(today) };
}
