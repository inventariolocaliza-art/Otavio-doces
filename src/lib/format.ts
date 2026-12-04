export const TZ = 'America/Sao_Paulo';

const brlFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numFmts = new Map<number, Intl.NumberFormat>();
function numFmt(d: number) {
  if (!numFmts.has(d)) numFmts.set(d, new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: d }));
  return numFmts.get(d)!;
}

export function brl(v: number | string | null | undefined): string {
  const n = Number(v ?? 0);
  return brlFmt.format(Number.isFinite(n) ? n : 0);
}

export function num(v: number | string | null | undefined, decimals = 3): string {
  const n = Number(v ?? 0);
  return numFmt(decimals).format(Number.isFinite(n) ? n : 0);
}

export function pct(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  return `${numFmt(1).format(Number(v))}%`;
}

export function qty(v: number | string | null | undefined, unit?: string | null): string {
  return `${num(v)}${unit ? ' ' + unit : ''}`;
}

/** 'YYYY-MM-DD' → 'DD/MM/AAAA' (sem conversão de fuso) */
export function fmtDate(d: string | null | undefined): string {
  if (!d) return '—';
  const [y, m, day] = d.slice(0, 10).split('-');
  if (!y || !m || !day) return d;
  return `${day}/${m}/${y}`;
}

/** timestamp ISO → 'DD/MM/AAAA HH:mm' no fuso de São Paulo */
export function fmtDateTime(ts: string | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(ts));
}

export function fmtTime(ts: string | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export function fmtMonth(d: string | null | undefined): string {
  if (!d) return '—';
  const [y, m] = d.slice(0, 7).split('-');
  return `${MONTHS[Number(m) - 1]}/${y}`;
}
export function monthName(m: number): string {
  return MONTHS[m - 1];
}

/** Data de hoje em São Paulo no formato YYYY-MM-DD */
export function todaySP(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Data de um timestamp em São Paulo (YYYY-MM-DD) */
export function dateSP(ts: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
}

/** Data/hora atual em São Paulo no formato do input datetime-local (YYYY-MM-DDTHH:mm) */
export function nowSPInput(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
}

/** Converte valor de datetime-local (horário de São Paulo, UTC−3) em ISO com fuso */
export function spInputToISO(v: string): string {
  if (!v) return new Date().toISOString();
  return `${v.length === 16 ? v + ':00' : v}-03:00`;
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Intervalo [início, fim] de datas em SP convertido para filtro de timestamp */
export function tsRange(start: string, end: string): { from: string; to: string } {
  return { from: `${start}T00:00:00-03:00`, to: `${addDays(end, 1)}T00:00:00-03:00` };
}

/** Converte texto digitado (aceita vírgula) em número. Retorna NaN se inválido. */
export function parseNum(v: string | number | null | undefined): number {
  if (typeof v === 'number') return v;
  if (v === null || v === undefined) return NaN;
  const s = String(v).trim().replace(/\s/g, '').replace(/R\$/i, '');
  if (s === '') return NaN;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}

/** Número → texto para inputs (com vírgula) */
export function toInput(n: number | string | null | undefined, decimals = 3): string {
  if (n === null || n === undefined || n === '') return '';
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return String(Math.round(v * 10 ** decimals) / 10 ** decimals).replace('.', ',');
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
}

export function daysUntil(date: string): number {
  const a = new Date(todaySP() + 'T12:00:00Z').getTime();
  const b = new Date(date.slice(0, 10) + 'T12:00:00Z').getTime();
  return Math.round((b - a) / 86400000);
}
