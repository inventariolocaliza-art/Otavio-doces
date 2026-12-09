/**
 * Substituto do cliente Supabase para a DEMONSTRAÇÃO (arquivo único, sem servidor).
 * Implementa a mesma interface usada pelas telas — consultas com relacionamentos (estilo PostgREST),
 * filtros, inserção/alteração/exclusão, funções (RPC), login, arquivos e funções de borda —
 * traduzindo tudo para SQL executado no PostgreSQL embutido (ver ./db.ts).
 */
import type { PGlite } from '@electric-sql/pglite';
import { DEMO_USER, demoPhotoUrl, getDb } from './db';

export const isSupabaseConfigured = true;
export const DEMO_LOGIN = { user: 'admin', password: '123' };

// ---------------------------------------------------------------- "Lembrar de mim" (igual ao sistema real)
const REMEMBER_KEY = 'og:remember';
const LAST_USER_KEY = 'og:last-user';
function safe<T>(fn: () => T, fallback: T): T { try { return fn(); } catch { return fallback; } }
export const loginPrefs = {
  getRemember: () => safe(() => localStorage.getItem(REMEMBER_KEY) !== '0', true),
  setRemember: (v: boolean) => safe(() => localStorage.setItem(REMEMBER_KEY, v ? '1' : '0'), undefined),
  getLastUser: () => safe(() => localStorage.getItem(LAST_USER_KEY) ?? '', ''),
  setLastUser: (u: string | null) => safe(() => (u ? localStorage.setItem(LAST_USER_KEY, u) : localStorage.removeItem(LAST_USER_KEY)), undefined),
};

// ---------------------------------------------------------------- inicialização + metadados do banco
type Rel = { fk: string; kind: 'm2o' | 'o2m'; table: string };
interface Meta { fks: { tbl: string; col: string; ref: string }[]; fns: Map<string, 'set' | 'void' | 'scalar'> }
let metaP: Promise<{ pg: PGlite; meta: Meta }> | null = null;
const fileUrls = new Map<string, string>();

function ready() {
  if (!metaP) {
    metaP = (async () => {
      const pg = await getDb();
      const fks = (await pg.query<{ tbl: string; col: string; ref: string }>(`
        select c.conrelid::regclass::text as tbl, a.attname as col, c.confrelid::regclass::text as ref
          from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
         where c.contype = 'f' and c.connamespace = 'public'::regnamespace`)).rows;
      const fnRows = (await pg.query<{ name: string; retset: boolean; ret: string }>(`
        select p.proname as name, p.proretset as retset, t.typname as ret
          from pg_proc p join pg_type t on t.oid = p.prorettype where p.pronamespace = 'public'::regnamespace`)).rows;
      const fns = new Map<string, 'set' | 'void' | 'scalar'>();
      fnRows.forEach((f) => fns.set(f.name, f.retset ? 'set' : f.ret === 'void' ? 'void' : 'scalar'));
      // arquivos (fotos/anexos) guardados no banco → URLs locais
      const files = await pg.query<{ path: string; mime: string; data: Uint8Array }>(`select path, mime, data from demo_files`);
      files.rows.forEach((f) => fileUrls.set(f.path, URL.createObjectURL(new Blob([f.data], { type: f.mime }))));
      return { pg, meta: { fks, fns } };
    })();
  }
  return metaP;
}
// começa a carregar assim que a página abre
setTimeout(() => { ready().catch(() => undefined); }, 0);

function relation(meta: Meta, from: string, to: string): Rel | null {
  const m2o = meta.fks.filter((f) => f.tbl === from && f.ref === to);
  if (m2o.length) {
    const pick = m2o.find((f) => f.col === `${to.replace(/s$/, '')}_id`) ?? m2o[0];
    return { fk: pick.col, kind: 'm2o', table: to };
  }
  const o2m = meta.fks.filter((f) => f.tbl === to && f.ref === from);
  if (o2m.length) return { fk: o2m[0].col, kind: 'o2m', table: to };
  return null;
}

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;
type DemoError = { message: string; code?: string; details?: string; hint?: string };
const toError = (e: unknown): DemoError => {
  const x = e as { message?: string; code?: string; detail?: string; hint?: string };
  return { message: x?.message ?? String(e), code: x?.code, details: x?.detail, hint: x?.hint };
};

/** Converte valores JS para parâmetros que o Postgres interpreta pelo tipo da coluna. */
function toParam(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (Array.isArray(v)) return `{${v.map((x) => (x === null ? 'NULL' : `"${String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`)).join(',')}}`;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}

// ---------------------------------------------------------------- select com relacionamentos (sintaxe PostgREST)
type Node = { kind: 'star' } | { kind: 'col'; name: string } | { kind: 'rel'; name: string; children: Node[] };

function parseSelect(spec: string): Node[] {
  const out: Node[] = [];
  let depth = 0, cur = '';
  const push = () => {
    const s = cur.trim(); cur = '';
    if (!s) return;
    const m = s.match(/^([\w]+)(?::[\w]+)?\((.*)\)$/s);
    if (m) out.push({ kind: 'rel', name: m[1], children: parseSelect(m[2]) });
    else if (s === '*') out.push({ kind: 'star' });
    else out.push({ kind: 'col', name: s.split(':').pop()!.trim() });
  };
  for (const ch of spec) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) push(); else cur += ch;
  }
  push();
  return out;
}

let aliasSeq = 0;
function rowJson(meta: Meta, table: string, alias: string, nodes: Node[]): string {
  const parts: string[] = [];
  const cols = nodes.filter((n): n is { kind: 'col'; name: string } => n.kind === 'col');
  if (nodes.some((n) => n.kind === 'star')) parts.push(`to_jsonb(${alias})`);
  else if (cols.length) parts.push(`jsonb_build_object(${cols.map((c) => `'${c.name}', ${alias}.${q(c.name)}`).join(', ')})`);
  else parts.push(`'{}'::jsonb`);
  for (const n of nodes) {
    if (n.kind !== 'rel') continue;
    const rel = relation(meta, table, n.name);
    if (!rel) throw new Error(`Relacionamento "${n.name}" não encontrado a partir de "${table}".`);
    const a2 = `t${++aliasSeq}`;
    const inner = rowJson(meta, rel.table, a2, n.children);
    const sub = rel.kind === 'm2o'
      ? `(select ${inner} from public.${q(rel.table)} ${a2} where ${a2}.id = ${alias}.${q(rel.fk)})`
      : `coalesce((select jsonb_agg(${inner}) from public.${q(rel.table)} ${a2} where ${a2}.${q(rel.fk)} = ${alias}.id), '[]'::jsonb)`;
    parts.push(`jsonb_build_object('${n.name}', ${sub})`);
  }
  return parts.join(' || ');
}

// ---------------------------------------------------------------- filtros
type Filter = { sql: (alias: string, p: unknown[]) => string };
const OPS: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };

function cmp(col: string, op: string, value: unknown): Filter {
  return {
    sql: (a, p) => {
      if (op === 'is') return `${a}.${q(col)} is ${value === null || value === 'null' ? 'null' : value === true || value === 'true' ? 'true' : 'false'}`;
      if (op === 'in') { p.push(toParam(value as unknown[])); return `${a}.${q(col)} = any($${p.length})`; }
      if ((op === 'eq' || op === 'neq') && value === null) return `${a}.${q(col)} is ${op === 'eq' ? '' : 'not '}null`;
      p.push(toParam(value)); return `${a}.${q(col)} ${OPS[op]} $${p.length}`;
    },
  };
}

/** Interpreta filtros .or() do PostgREST, ex.: "a.is.null,and(b.gte.1,b.lte.2)". */
function parseOr(expr: string, joiner = 'or'): Filter {
  const items: string[] = [];
  let depth = 0, cur = '';
  for (const ch of expr) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { items.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) items.push(cur);
  const subs: Filter[] = items.map((it) => {
    const g = it.match(/^(and|or)\((.*)\)$/s);
    if (g) return parseOr(g[2], g[1]);
    const [col, op, ...rest] = it.split('.');
    const raw = rest.join('.');
    if (op === 'in') return cmp(col, 'in', raw.replace(/^\(|\)$/g, '').split(','));
    return cmp(col, op, raw);
  });
  return { sql: (a, p) => `(${subs.map((s) => s.sql(a, p)).join(` ${joiner} `)})` };
}

// ---------------------------------------------------------------- construtor de consultas
type Result<T = unknown> = { data: T | null; error: DemoError | null };

class Query implements PromiseLike<Result> {
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select';
  private cols = '*';
  private returning = false;
  private filters: Filter[] = [];
  private orders: { col: string; asc: boolean; nullsFirst?: boolean }[] = [];
  private lim?: number;
  private one: '' | 'single' | 'maybe' = '';
  private payload: Record<string, unknown> | Record<string, unknown>[] | null = null;

  constructor(private table: string) {}

  select(cols = '*') { if (this.op === 'select') this.cols = cols; else { this.returning = true; this.cols = cols; } return this; }
  insert(v: Record<string, unknown> | Record<string, unknown>[]) { this.op = 'insert'; this.payload = v; return this; }
  update(v: Record<string, unknown>) { this.op = 'update'; this.payload = v; return this; }
  delete() { this.op = 'delete'; return this; }
  eq(c: string, v: unknown) { this.filters.push(cmp(c, 'eq', v)); return this; }
  neq(c: string, v: unknown) { this.filters.push(cmp(c, 'neq', v)); return this; }
  gt(c: string, v: unknown) { this.filters.push(cmp(c, 'gt', v)); return this; }
  gte(c: string, v: unknown) { this.filters.push(cmp(c, 'gte', v)); return this; }
  lt(c: string, v: unknown) { this.filters.push(cmp(c, 'lt', v)); return this; }
  lte(c: string, v: unknown) { this.filters.push(cmp(c, 'lte', v)); return this; }
  in(c: string, v: unknown[]) { this.filters.push(cmp(c, 'in', v)); return this; }
  is(c: string, v: unknown) { this.filters.push(cmp(c, 'is', v)); return this; }
  or(expr: string) { this.filters.push(parseOr(expr)); return this; }
  order(col: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) { this.orders.push({ col, asc: o.ascending !== false, nullsFirst: o.nullsFirst }); return this; }
  limit(n: number) { this.lim = n; return this; }
  single() { this.one = 'single'; return this; }
  maybeSingle() { this.one = 'maybe'; return this; }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, fail?: ((r: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return this.run().then(ok, fail);
  }

  private where(alias: string, p: unknown[]) {
    return this.filters.length ? ` where ${this.filters.map((f) => f.sql(alias, p)).join(' and ')}` : '';
  }

  private async selectRows(pg: PGlite, meta: Meta, extra?: { ids: string[] }): Promise<unknown[]> {
    aliasSeq = 0;
    const p: unknown[] = [];
    const json = rowJson(meta, this.table, 't0', parseSelect(this.cols));
    let sql = `select ${json} as j from public.${q(this.table)} t0`;
    if (extra) { p.push(toParam(extra.ids)); sql += ` where t0.id = any($1) order by array_position($1::uuid[], t0.id)`; }
    else {
      sql += this.where('t0', p);
      if (this.orders.length) sql += ' order by ' + this.orders.map((o) =>
        `t0.${q(o.col)} ${o.asc ? 'asc' : 'desc'} nulls ${(o.nullsFirst ?? !o.asc) ? 'first' : 'last'}`).join(', ');
      if (this.lim) sql += ` limit ${Number(this.lim)}`;
    }
    const r = await pg.query<{ j: unknown }>(sql, p);
    return r.rows.map((x) => x.j);
  }

  private async run(): Promise<Result> {
    try {
      const { pg, meta } = await ready();
      let rows: unknown[] | null = null;
      if (this.op === 'select') {
        rows = await this.selectRows(pg, meta);
      } else if (this.op === 'insert') {
        const list = Array.isArray(this.payload) ? this.payload : [this.payload!];
        const cols = [...new Set(list.flatMap((o) => Object.keys(o).filter((k) => o[k] !== undefined)))];
        const p: unknown[] = [];
        const values = list.map((o) => `(${cols.map((c) => { if (o[c] === undefined) return 'default'; p.push(toParam(o[c])); return `$${p.length}`; }).join(', ')})`).join(', ');
        const r = await pg.query<{ id: string }>(`insert into public.${q(this.table)} (${cols.map(q).join(', ')}) values ${values} returning id`, p);
        if (this.returning) rows = await this.selectRows(pg, meta, { ids: r.rows.map((x) => x.id) });
      } else if (this.op === 'update') {
        const p: unknown[] = [];
        const sets = Object.entries(this.payload!).filter(([, v]) => v !== undefined).map(([k, v]) => { p.push(toParam(v)); return `${q(k)} = $${p.length}`; });
        const r = await pg.query<{ id: string }>(`update public.${q(this.table)} as t0 set ${sets.join(', ')}${this.where('t0', p)} returning t0.id`, p);
        if (this.returning) rows = await this.selectRows(pg, meta, { ids: r.rows.map((x) => x.id) });
      } else {
        const p: unknown[] = [];
        const r = await pg.query<{ j: unknown }>(`delete from public.${q(this.table)} as t0${this.where('t0', p)} returning to_jsonb(t0) as j`, p);
        if (this.returning) rows = r.rows.map((x) => x.j);
      }
      if (this.one) {
        const list = rows ?? [];
        if (list.length === 1) return { data: list[0], error: null };
        if (list.length === 0 && this.one === 'maybe') return { data: null, error: null };
        return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } };
      }
      return { data: rows, error: null };
    } catch (e) {
      return { data: null, error: toError(e) };
    }
  }
}

// ---------------------------------------------------------------- RPC (funções do banco)
async function callRpc(fn: string, args: Record<string, unknown> = {}): Promise<Result> {
  try {
    const { pg, meta } = await ready();
    const kind = meta.fns.get(fn);
    if (!kind) throw new Error(`Função "${fn}" não encontrada.`);
    const p: unknown[] = [];
    const named = Object.entries(args).filter(([, v]) => v !== undefined).map(([k, v]) => {
      p.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
      return `${q(k)} => $${p.length}`;
    }).join(', ');
    const call = `public.${q(fn)}(${named})`;
    if (kind === 'set') {
      const r = await pg.query<{ j: unknown }>(`select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) as j from ${call} x`, p);
      return { data: r.rows[0]?.j ?? [], error: null };
    }
    if (kind === 'void') { await pg.query(`select ${call}`, p); return { data: null, error: null }; }
    const r = await pg.query<{ j: unknown }>(`select to_jsonb(${call}) as j`, p);
    return { data: r.rows[0]?.j ?? null, error: null };
  } catch (e) {
    return { data: null, error: toError(e) };
  }
}

// ---------------------------------------------------------------- login de demonstração
type Session = { access_token: string; user: { id: string; email: string; user_metadata: { full_name: string } } };
type AuthCb = (event: string, session: Session | null) => void;
const SESSION_KEY = 'og-demo-session';
const authListeners = new Set<AuthCb>();
const makeSession = (): Session => ({ access_token: 'demo', user: { id: DEMO_USER.id, email: DEMO_USER.email, user_metadata: { full_name: DEMO_USER.name } } });
const readSession = (): Session | null => safe(() => (localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) ? makeSession() : null), null);
const notify = (ev: string, s: Session | null) => authListeners.forEach((cb) => setTimeout(() => cb(ev, s), 0));
const unavailable = (what: string) => ({ data: { user: null, session: null }, error: { message: `${what} não está disponível na demonstração.` } });

const auth = {
  async getSession() { return { data: { session: readSession() }, error: null }; },
  onAuthStateChange(cb: AuthCb) { authListeners.add(cb); return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } }; },
  async signInWithPassword({ email, password }: { email: string; password: string }) {
    const user = email.trim().toLowerCase();
    if ((user === DEMO_USER.email || user === DEMO_LOGIN.user) && password === DEMO_LOGIN.password) {
      safe(() => { (loginPrefs.getRemember() ? localStorage : sessionStorage).setItem(SESSION_KEY, '1'); }, undefined);
      const s = makeSession();
      notify('SIGNED_IN', s);
      return { data: { session: s, user: s.user }, error: null };
    }
    return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
  },
  async signOut() {
    safe(() => { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); }, undefined);
    notify('SIGNED_OUT', null);
    return { error: null };
  },
  async signUp() { return unavailable('Criar conta'); },
  async resetPasswordForEmail() { return unavailable('Recuperar senha'); },
  async updateUser() { return { data: { user: makeSession().user }, error: null }; },
};

// ---------------------------------------------------------------- arquivos (fotos e anexos)
function storageFrom(bucket: string) {
  const key = (path: string) => `${bucket}/${path}`;
  return {
    async upload(path: string, file: Blob, opts?: { contentType?: string }) {
      try {
        const { pg } = await ready();
        const data = new Uint8Array(await file.arrayBuffer());
        const mime = opts?.contentType || file.type || 'application/octet-stream';
        await pg.query(`insert into demo_files (path, mime, data) values ($1, $2, $3) on conflict (path) do update set data = excluded.data, mime = excluded.mime`, [key(path), mime, data]);
        fileUrls.set(key(path), URL.createObjectURL(new Blob([data], { type: mime })));
        return { data: { path }, error: null };
      } catch (e) { return { data: null, error: toError(e) }; }
    },
    getPublicUrl(path: string) { return { data: { publicUrl: demoPhotoUrl(path) ?? fileUrls.get(key(path)) ?? '' } }; },
    async createSignedUrl(path: string) {
      await ready();
      const url = fileUrls.get(key(path));
      return url ? { data: { signedUrl: url }, error: null } : { data: null, error: { message: 'Arquivo não encontrado.' } };
    },
    async remove(paths: string[]) {
      const { pg } = await ready();
      await pg.query(`delete from demo_files where path = any($1)`, [toParam(paths.map(key))]);
      paths.forEach((pth) => fileUrls.delete(key(pth)));
      return { data: null, error: null };
    },
  };
}

// ---------------------------------------------------------------- cliente
export const supabase = {
  from: (table: string) => new Query(table),
  rpc: (fn: string, args?: Record<string, unknown>) => callRpc(fn, args),
  auth,
  storage: { from: storageFrom },
  functions: {
    async invoke(name: string, opts: { body?: { action?: string } } = {}) {
      if (name === 'fiscal' && opts.body?.action === 'status') {
        return { data: { configured: false, message: 'Modo demonstração: a emissão fiscal real fica desativada.' }, error: null };
      }
      return { data: null, error: { message: 'Emissão fiscal indisponível no modo demonstração.' } };
    },
  },
};

export const signupClient = supabase; // demonstração: signUp responde "indisponível"

export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await callRpc(fn, args);
  if (error) throw error;
  return data as T;
}

export function must<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}
