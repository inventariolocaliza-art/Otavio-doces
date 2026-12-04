import { useEffect, useRef, useState, type ElementType } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';

export type NavSubItem = {
  label: string;
  description: string;
  icon: ElementType;
  /** rota interna (React Router) */
  to: string;
};

export type NavItem = {
  id: number;
  label: string;
  /** item sem submenu: navega direto */
  link?: string;
  subMenus?: { title: string; items: NavSubItem[] }[];
  /** destaca o item quando a tela atual pertence a ele */
  active?: boolean;
};

/**
 * Menu horizontal com painéis suspensos animados (hover no desktop, clique em telas de toque).
 * Adaptado ao visual do sistema: pílula de vidro + verde floresta / dourado.
 */
export function DropdownNavigation({ navItems, className = '', label = 'Menu principal' }: { navItems: NavItem[]; className?: string; label?: string }) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const ref = useRef<HTMLUListElement>(null);

  // fecha ao clicar fora ou pressionar Esc
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpenMenu(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenMenu(null); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, []);

  const baseClass = 'relative flex cursor-pointer items-center justify-center gap-1 rounded-full px-4 py-1.5 text-sm font-semibold transition-colors duration-300';
  const itemClass = (navItem: NavItem) =>
    `${baseClass} ${navItem.active ? 'bg-forest text-gold shadow' : 'text-forest/70 hover:text-forest'}`;
  const highlight = (navItem: NavItem) =>
    !navItem.active && (hovered === navItem.id || openMenu === navItem.label) && (
      <motion.div layoutId="hover-bg" className="absolute inset-0 -z-10 size-full bg-forest/10" style={{ borderRadius: 99 }} />
    );

  return (
    <nav className={className} aria-label={label}>
      <ul ref={ref} className="glass-pill relative flex items-center p-1">
        {navItems.map((navItem) => (
          <li
            key={navItem.label}
            className="relative isolate"
            onMouseEnter={() => setOpenMenu(navItem.label)}
            onMouseLeave={() => setOpenMenu(null)}
          >
            {navItem.subMenus ? (
              <button
                type="button"
                className={`group ${itemClass(navItem)}`}
                aria-expanded={openMenu === navItem.label}
                aria-haspopup="true"
                onClick={() => setOpenMenu(navItem.label)}
                onMouseEnter={() => setHovered(navItem.id)}
                onMouseLeave={() => setHovered(null)}
              >
                <span>{navItem.label}</span>
                <ChevronDown className={`h-4 w-4 transition-transform duration-300 group-hover:rotate-180 ${openMenu === navItem.label ? 'rotate-180' : ''}`} />
                {highlight(navItem)}
              </button>
            ) : (
              <Link to={navItem.link ?? '#'} className={itemClass(navItem)} aria-current={navItem.active ? 'page' : undefined}onMouseEnter={() => setHovered(navItem.id)} onMouseLeave={() => setHovered(null)}>
                <span>{navItem.label}</span>
                {highlight(navItem)}
              </Link>
            )}

            <AnimatePresence>
              {openMenu === navItem.label && navItem.subMenus && (
                <div className="absolute left-1/2 top-full z-50 w-auto -translate-x-1/2 pt-3">
                  <motion.div
                    className="w-max border border-forest/10 bg-[#FCFBF8] p-5 shadow-[0_18px_50px_rgba(41,59,49,0.22)]"
                    style={{ borderRadius: 24 }}
                    layoutId="menu"
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                  >
                    <div className="flex w-fit shrink-0 space-x-9 overflow-hidden">
                      {navItem.subMenus.map((sub) => (
                        <motion.div layout className="w-full" key={sub.title}>
                          <h3 className="mb-4 text-[11px] font-semibold uppercase tracking-wider text-forest/50">{sub.title}</h3>
                          <ul className="space-y-5">
                            {sub.items.map((item) => {
                              const Icon = item.icon;
                              return (
                                <li key={item.label}>
                                  <Link to={item.to} onClick={() => setOpenMenu(null)} className="group flex items-start space-x-3">
                                    <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-forest/10 bg-white/70 text-forest transition-colors duration-300 group-hover:border-gold group-hover:bg-forest group-hover:text-gold">
                                      <Icon className="h-[18px] w-[18px] flex-none" />
                                    </div>
                                    <div className="w-max leading-5">
                                      <p className="shrink-0 text-sm font-semibold text-forest">{item.label}</p>
                                      <p className="shrink-0 text-xs text-gray-500 transition-colors duration-300 group-hover:text-forest">{item.description}</p>
                                    </div>
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                        </motion.div>
                      ))}
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>
          </li>
        ))}
      </ul>
    </nav>
  );
}
