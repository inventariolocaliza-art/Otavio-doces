import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && key && !url.includes('SEU-PROJETO'));

// "Lembrar de mim": com a opção ligada a sessão fica no localStorage (sobrevive ao fechar o navegador);
// desligada, fica no sessionStorage (termina ao fechar). A senha nunca é armazenada pelo sistema.
const REMEMBER_KEY = 'og:remember';
const LAST_USER_KEY = 'og:last-user';

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}

export const loginPrefs = {
  getRemember: () => safe(() => localStorage.getItem(REMEMBER_KEY) !== '0', true),
  setRemember: (v: boolean) => safe(() => localStorage.setItem(REMEMBER_KEY, v ? '1' : '0'), undefined),
  getLastUser: () => safe(() => localStorage.getItem(LAST_USER_KEY) ?? '', ''),
  setLastUser: (u: string | null) => safe(() => (u ? localStorage.setItem(LAST_USER_KEY, u) : localStorage.removeItem(LAST_USER_KEY)), undefined),
};

const authStorage = {
  getItem: (k: string) => safe(() => localStorage.getItem(k) ?? sessionStorage.getItem(k), null),
  setItem: (k: string, v: string) => safe(() => {
    if (loginPrefs.getRemember()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); }
    else { sessionStorage.setItem(k, v); localStorage.removeItem(k); }
  }, undefined),
  removeItem: (k: string) => safe(() => { localStorage.removeItem(k); sessionStorage.removeItem(k); }, undefined),
};

export const supabase = createClient(url || 'http://localhost:54321', key || 'anon-key-ausente', {
  auth: { persistSession: true, autoRefreshToken: true, storage: authStorage },
});

/** Cliente sem sessão guardada: o proprietário cria contas de outros sem ser desconectado. */
export const signupClient = createClient(url || 'http://localhost:54321', key || 'anon-key-ausente', {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'otavio-signup' },
});

/** Executa uma função (RPC) do banco e lança o erro em caso de falha. */
export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

/** Lança o erro de uma resposta do Supabase, ou devolve os dados. */
export function must<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}
