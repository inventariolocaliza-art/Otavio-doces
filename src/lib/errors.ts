interface PgLikeError { message?: string; code?: string; details?: string; hint?: string; status?: number }

/** Traduz erros do Supabase/PostgreSQL em mensagens claras em português. */
export function friendlyError(err: unknown): string {
  if (!err) return 'Erro desconhecido.';
  if (typeof err === 'string') return err;
  const e = err as PgLikeError;
  const msg = e.message ?? String(err);

  if (msg.startsWith('ESTOQUE_INSUFICIENTE:')) return 'Estoque insuficiente: ' + msg.replace('ESTOQUE_INSUFICIENTE:', '').trim();
  if (msg.includes('Invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (msg.includes('Email not confirmed')) return 'Confirme seu e-mail antes de entrar (verifique sua caixa de entrada).';
  if (msg.includes('User already registered')) return 'Este e-mail já está cadastrado.';
  if (msg.includes('Password should be')) return 'A senha deve ter pelo menos 6 caracteres.';
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) return 'Não foi possível conectar ao servidor. Verifique sua internet.';
  if (msg.includes('JWT expired')) return 'Sua sessão expirou. Entre novamente.';

  switch (e.code) {
    case '23505':
      if (msg.includes('access_key') || msg.includes('invoice_key')) return 'Já existe um documento com esta chave de acesso.';
      if (msg.includes('financial_transactions_source_uk')) return 'Este lançamento já foi registrado no financeiro (evitada duplicidade).';
      return 'Já existe um registro com esses dados (nome ou documento duplicado).';
    case '23503':
      return 'Este registro está vinculado a outros dados e não pode ser removido. Inative-o em vez de excluir.';
    case '23514':
      return 'Algum valor informado é inválido (verifique quantidades e valores).';
    case '23502':
      return 'Preencha todos os campos obrigatórios.';
    case '42501':
      return msg.includes('Acesso negado') || msg.includes('Somente') ? msg : 'Você não tem permissão para realizar esta operação.';
    case 'PGRST116':
      return 'Registro não encontrado ou sem permissão de acesso.';
    case '22P02':
      return 'Formato de dado inválido.';
  }
  return msg;
}

export function isStockError(err: unknown): boolean {
  const m = (err as PgLikeError)?.message ?? '';
  return m.startsWith('ESTOQUE_INSUFICIENTE');
}
