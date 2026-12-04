import { useId, type CSSProperties } from 'react';

const NAME = 'Otávio Augusto';

/** Monograma "OA" em círculo dourado. `animated` desenha o traço na entrada. */
export function LogoMark({ size = 72, animated = false, className = '' }: { size?: number; animated?: boolean; className?: string }) {
  // id único: com id fixo, uma instância escondida (display:none) quebra o gradiente das outras
  const gid = `oa-gold-${useId().replace(/:/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F1DDB1" />
          <stop offset="50%" stopColor="#DDB875" />
          <stop offset="100%" stopColor="#B8914F" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="46" fill="none" stroke={`url(#${gid})`} strokeWidth="1.2"
        pathLength={1} className={animated ? 'logo-draw' : ''} />
      <circle cx="50" cy="50" r="41" fill="none" stroke={`url(#${gid})`} strokeWidth="0.5" opacity="0.5"
        pathLength={1} className={animated ? 'logo-draw logo-draw-delay' : ''} />
      <g className={animated ? 'logo-fade-in' : ''} style={animated ? { animationDelay: '0.7s' } : undefined}>
        <text x="41" y="62" textAnchor="middle" fontFamily="'Playfair Display', Georgia, serif" fontSize="40" fontWeight="500" fill={`url(#${gid})`}>O</text>
        <text x="60" y="66" textAnchor="middle" fontFamily="'Playfair Display', Georgia, serif" fontSize="40" fontStyle="italic" fontWeight="500" fill={`url(#${gid})`}>A</text>
      </g>
      {/* losangos nos polos */}
      <path d="M50 1.5 l2 2.5 -2 2.5 -2 -2.5z" fill="#DDB875" className={animated ? 'logo-fade-in' : ''} style={animated ? { animationDelay: '1.1s' } : undefined} />
      <path d="M50 93.5 l2 2.5 -2 2.5 -2 -2.5z" fill="#DDB875" className={animated ? 'logo-fade-in' : ''} style={animated ? { animationDelay: '1.1s' } : undefined} />
    </svg>
  );
}

/** Logo principal animada (tela de login). */
export function LogoHero({ className = '' }: { className?: string }) {
  return (
    <div className={`flex flex-col items-center text-center ${className}`} role="img" aria-label="Otávio Augusto Doces">
      <LogoMark size={96} animated className="mb-7" />
      <div className="relative font-serif text-5xl font-medium leading-tight tracking-tight xl:text-6xl" aria-hidden="true">
        <span className="text-gold">
          {Array.from(NAME).map((ch, i) => (
            <span key={i} className="logo-letter inline-block" style={{ animationDelay: `${0.5 + i * 0.045}s` } as CSSProperties}>
              {ch === ' ' ? ' ' : ch}
            </span>
          ))}
        </span>
        {/* camada de brilho que atravessa o nome */}
        <span className="logo-shine pointer-events-none absolute inset-0 whitespace-nowrap">{NAME}</span>
      </div>
      <div className="mt-5 flex items-center gap-3" aria-hidden="true">
        <span className="logo-line-l h-px w-16 bg-gradient-to-l from-gold to-transparent" />
        <span className="logo-fade-in h-1.5 w-1.5 rotate-45 bg-gold" style={{ animationDelay: '1.3s' }} />
        <span className="logo-line-r h-px w-16 bg-gradient-to-r from-gold to-transparent" />
      </div>
      <p className="logo-tracking mt-4 font-caps text-sm font-medium text-gold/90" aria-hidden="true">DOCES</p>
    </div>
  );
}

/** Versão compacta para a barra lateral. */
export function LogoCompact({ className = '' }: { className?: string }) {
  return (
    <div className={`group flex items-center gap-3 ${className}`} role="img" aria-label="Otávio Augusto Doces">
      <LogoMark size={44} className="shrink-0 transition-transform duration-700 group-hover:rotate-[360deg]" />
      <div className="min-w-0 leading-none" aria-hidden="true">
        <p className="logo-shimmer-hover whitespace-nowrap font-serif text-[19px] font-medium text-gold">Otávio Augusto</p>
        <p className="mt-1.5 font-caps text-[9px] font-medium tracking-[0.42em] text-gold/70">DOCES</p>
      </div>
    </div>
  );
}
