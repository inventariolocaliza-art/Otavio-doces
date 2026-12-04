import { useState } from 'react';
import { Package } from 'lucide-react';
import { productPhotoUrl } from '@/lib/productPhotos';

/** Miniatura da foto do produto, com marcador elegante quando não há foto. */
export function ProductThumb({ path, name, size = 44, onClick, className = '' }: {
  path: string | null | undefined; name: string; size?: number; onClick?: () => void; className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const url = productPhotoUrl(path);
  const style = { width: size, height: size };
  const base = `shrink-0 overflow-hidden rounded-xl ring-1 ring-forest-100 ${onClick ? 'cursor-zoom-in transition hover:ring-2 hover:ring-gold' : ''} ${className}`;

  if (!url || broken) {
    return (
      <span style={style} className={`${base} flex items-center justify-center bg-gradient-to-br from-cream to-gold-100 text-gold-600`} aria-hidden="true">
        <Package style={{ width: size * 0.42, height: size * 0.42 }} strokeWidth={1.5} />
      </span>
    );
  }
  const img = <img src={url} alt={name} loading="lazy" onError={() => setBroken(true)} className="h-full w-full object-cover" />;
  // só vira botão quando é clicável (evita botão dentro de botão, ex.: listas de seleção)
  if (!onClick) return <span style={style} className={`${base} block bg-cream`}>{img}</span>;
  return (
    <button type="button" onClick={onClick} style={style} className={`${base} bg-cream p-0`} aria-label={`Ver foto de ${name}`}>
      {img}
    </button>
  );
}
