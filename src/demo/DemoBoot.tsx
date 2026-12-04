import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getDb, onProgress, resetDemo } from './db';
import { LogoMark } from '@/components/brand/Logo';

/** Tela de preparação da demonstração (o banco é criado no navegador na primeira abertura). */
function Boot({ onDone }: { onDone: () => void }) {
  const [msg, setMsg] = useState('Preparando demonstração...');
  const [error, setError] = useState<string | null>(null);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const off = onProgress(setMsg);
    getDb()
      .then(() => { setFading(true); setTimeout(onDone, 450); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => { off(); };
  }, [onDone]);

  return (
    <div className={`fixed inset-0 z-[200] flex flex-col items-center justify-center bg-forest text-center transition-opacity duration-500 ${fading ? 'opacity-0' : 'opacity-100'}`}>
      <LogoMark size={88} animated />
      <p className="mt-6 font-serif text-3xl text-gold">Otávio Augusto</p>
      <p className="mt-1 font-caps text-xs tracking-[0.5em] text-gold/70">DOCES</p>
      {error ? (
        <div className="mt-8 max-w-md rounded-xl bg-white/10 p-4 text-sm text-white">
          Não foi possível iniciar a demonstração neste navegador: {error}
          <br />Use o Google Chrome, Microsoft Edge ou Firefox atualizados.
        </div>
      ) : (
        <>
          <div className="mt-10 h-1 w-56 overflow-hidden rounded-full bg-white/10">
            <div className="h-full w-1/3 animate-[demo-load_1.2s_ease-in-out_infinite] rounded-full bg-gold" />
          </div>
          <p className="mt-4 text-sm text-white/80">{msg}</p>
          <p className="mt-1 text-xs text-white/50">Na primeira abertura leva alguns segundos — depois fica salvo neste navegador.</p>
        </>
      )}
      <style>{`@keyframes demo-load { 0% { transform: translateX(-100%); } 100% { transform: translateX(300%); } }`}</style>
    </div>
  );
}

export function mountDemoBoot() {
  (window as unknown as { __otavioResetDemo?: () => void }).__otavioResetDemo = () => { resetDemo(); };
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  root.render(<Boot onDone={() => { root.unmount(); el.remove(); }} />);
}
