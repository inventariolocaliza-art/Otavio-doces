import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Executa ações vindas da URL (atalhos do menu de ações rápidas) e limpa os parâmetros.
 * ?acao=nova → abre o formulário de cadastro · ?aba=xyz → seleciona a aba.
 */
export function useUrlAction(handlers: { acao?: (v: string) => void; aba?: (v: string) => void }) {
  const [params, setParams] = useSearchParams();
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const acao = params.get('acao');
    const aba = params.get('aba');
    if (!acao && !aba) return;
    if (aba) ref.current.aba?.(aba);
    if (acao) ref.current.acao?.(acao);
    setParams({}, { replace: true });
  }, [params, setParams]);
}
