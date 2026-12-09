/**
 * Banco de dados da DEMONSTRAÇÃO: PostgreSQL rodando no próprio navegador (PGlite/WASM).
 * Executa exatamente as mesmas migrações do sistema real (supabase/migrations), então
 * todas as regras de negócio (estoque, vendas, feiras, financeiro...) são idênticas.
 * Os dados ficam salvos apenas neste navegador (IndexedDB).
 */
import { PGlite } from '@electric-sql/pglite';
import wasmGzUrl from '../../demo-assets/postgres.wasm.gz?url';
import dataGzUrl from '../../demo-assets/postgres.data.gz?url';
import m1 from '../../supabase/migrations/0001_schema.sql?raw';
import m2 from '../../supabase/migrations/0002_security.sql?raw';
import m3 from '../../supabase/migrations/0003_business.sql?raw';
import m4 from '../../supabase/migrations/0004_reports.sql?raw';
import m5 from '../../supabase/migrations/0005_storage_seed.sql?raw';
import m6 from '../../supabase/migrations/0006_product_photos.sql?raw';
import m7 from '../../supabase/migrations/0007_vitrine.sql?raw';
import m8 from '../../supabase/migrations/0008_pedidos_site.sql?raw';
import m10 from '../../supabase/migrations/0010_product_description.sql?raw';
import m11 from '../../supabase/migrations/0011_product_featured.sql?raw';
import { seedDemo } from './seed';

export const DEMO_DB_NAME = 'otavio-demo-v1';
export const DEMO_USER = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@otavio.local', name: 'Administrador' };

/** Estruturas do Supabase que o sistema espera (auth, storage, papéis). */
const SUPABASE_STUB = `
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create schema if not exists storage;
create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create or replace function auth.role() returns text language sql stable as $f$ select nullif(current_setting('request.jwt.claim.role', true), '') $f$;
create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql as $f$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $f$;
`;

const DEMO_EXTRA = `
create table if not exists public.demo_files (path text primary key, mime text not null, data bytea not null, created_at timestamptz default now());
create table if not exists public.demo_meta (key text primary key, value text);
`;

async function gunzip(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  const buf = await res.arrayBuffer();
  // o servidor de desenvolvimento envia .gz com "Content-Encoding: gzip" e o navegador já descompacta:
  // só descompacta aqui se ainda houver a assinatura gzip (1f 8b)
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export type Progress = (msg: string) => void;
let instance: Promise<PGlite> | null = null;
const listeners = new Set<Progress>();
let lastMsg = 'Preparando demonstração...';
export function onProgress(fn: Progress) { listeners.add(fn); fn(lastMsg); return () => listeners.delete(fn); }
function progress(msg: string) { lastMsg = msg; listeners.forEach((l) => l(msg)); }

async function create(): Promise<PGlite> {
  progress('Carregando banco de dados...');
  const [wasm, data] = await Promise.all([gunzip(wasmGzUrl), gunzip(dataGzUrl)]);
  const wasmModule = await WebAssembly.compile(wasm);
  const fsBundle = new Blob([data]);
  let pg: PGlite;
  try {
    pg = await PGlite.create({ dataDir: `idb://${DEMO_DB_NAME}`, wasmModule, fsBundle });
  } catch {
    // navegador sem IndexedDB disponível: usa memória (dados somem ao fechar)
    pg = await PGlite.create({ wasmModule, fsBundle });
  }
  const ready = await pg.query<{ ok: string | null }>(`select to_regclass('public.demo_meta')::text as ok`);
  if (!ready.rows[0]?.ok) {
    progress('Criando estrutura do sistema...');
    await pg.exec(SUPABASE_STUB);
    for (const sql of [m1.replace(/create extension if not exists pgcrypto;/i, ''), m2, m3, m4, m5, m6]) await pg.exec(sql);
    await pg.exec(DEMO_EXTRA);
    await pg.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
      [DEMO_USER.id, DEMO_USER.email, JSON.stringify({ full_name: DEMO_USER.name })]);
    await pg.query(`select set_config('request.jwt.claim.sub', $1, false)`, [DEMO_USER.id]);
    progress('Gerando dados de demonstração...');
    await seedDemo(pg, progress);
    await pg.query(`insert into demo_meta values ('seeded_at', now()::text)`);
  }
  await pg.query(`select set_config('request.jwt.claim.sub', $1, false)`, [DEMO_USER.id]);
  // Vitrine (0007): também aplicada em demonstrações criadas antes dela existir
  const hasShowcase = await pg.query<{ ok: string | null }>(`select to_regclass('public.showcase_movements')::text as ok`);
  if (!hasShowcase.rows[0]?.ok) {
    progress('Atualizando estrutura (vitrine)...');
    await pg.exec(m7);
    // dados de exemplo: leva cerca de 40% de cada produto à venda para a vitrine
    await pg.exec(`
      select public.showcase_move(id, 'repor', ceil(current_qty * 0.4), 'Vitrine inicial da demonstração')
        from products
       where active and kind in ('produto_acabado','mercadoria') and current_qty >= 1;
    `);
  }
  // Pedidos do site (0008)
  const hasOrders = await pg.query<{ ok: string | null }>(`select to_regclass('public.web_orders')::text as ok`);
  if (!hasOrders.rows[0]?.ok) {
    progress('Atualizando estrutura (pedidos do site)...');
    await pg.exec(m8);
  }
  // Descrição do produto (0010)
  const hasDesc = await pg.query(`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'description'`);
  if (!hasDesc.rows.length) await pg.exec(m10);
  // Destaques do cardápio (0011)
  const hasFeat = await pg.query(`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'featured'`);
  if (!hasFeat.rows.length) await pg.exec(m11);
  await addDemoPhotos(pg);
  progress('Pronto');
  return pg;
}

/** Fotos de exemplo (src/demo/fotos, créditos em CREDITOS.md), embutidas no arquivo da demonstração. */
const PHOTO_URLS = import.meta.glob('./fotos/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const DEMO_PHOTOS: Record<string, string> = {
  'Brigadeiro tradicional': 'brigadeiro-tradicional',
  'Brigadeiro gourmet': 'brigadeiro-gourmet',
  'Beijinho': 'beijinho',
  'Bolo de pote de chocolate': 'bolo-de-pote',
  'Brownie': 'brownie',
  'Trufa de chocolate': 'trufa',
};

const EXAMPLE_PREFIX = 'exemplo/';

/** Endereço de uma foto de exemplo ("exemplo/brownie.jpg"), ou null se o caminho não for de exemplo. */
export function demoPhotoUrl(path: string): string | null {
  if (!path.startsWith(EXAMPLE_PREFIX)) return null;
  return PHOTO_URLS[`./fotos/${path.slice(EXAMPLE_PREFIX.length)}`] ?? null;
}

/**
 * Coloca as fotos de exemplo nos produtos sem foto (uma vez por banco). O produto aponta direto
 * para a imagem embutida ("exemplo/x.jpg"), sem copiar os bytes para o banco.
 */
async function addDemoPhotos(pg: PGlite) {
  const done = await pg.query(`select 1 from demo_meta where key = 'fotos_v2'`);
  if (done.rows.length) return;
  // versão anterior copiava as fotos para demo_files; troca por referência direta
  await pg.query(`delete from demo_files where path like 'produtos/%/exemplo-%'`);
  for (const [name, file] of Object.entries(DEMO_PHOTOS)) {
    await pg.query(
      `update products set image_path = $1 where name = $2 and (image_path is null or image_path like '%/exemplo-%')`,
      [`${EXAMPLE_PREFIX}${file}.jpg`, name]);
  }
  await pg.query(`insert into demo_meta values ('fotos_v2', now()::text)`);
}

export function getDb(): Promise<PGlite> {
  if (!instance) instance = create();
  return instance;
}

/** Apaga todos os dados da demonstração e recarrega a página (volta ao estado inicial). */
export async function resetDemo() {
  try { (await instance)?.close(); } catch { /* ignora */ }
  await new Promise<void>((res) => {
    const req = indexedDB.deleteDatabase(`/pglite/${DEMO_DB_NAME}`);
    req.onsuccess = req.onerror = req.onblocked = () => res();
  });
  try { localStorage.removeItem('og-demo-session'); } catch { /* ignora */ }
  location.reload();
}
