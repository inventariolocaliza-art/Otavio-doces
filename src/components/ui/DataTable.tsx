import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Inbox } from 'lucide-react';
import { Spinner } from './Misc';

export interface Column<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  className?: string;
  /** esconde a coluna em telas pequenas */
  hideOnMobile?: boolean;
}

export function DataTable<T>({
  columns, rows, loading, error, empty = 'Nenhum registro encontrado.', onRowClick, rowKey, pageSize = 25, footer, rowClassName,
}: {
  columns: Column<T>[]; rows: T[] | null | undefined; loading?: boolean; error?: string | null; empty?: ReactNode;
  onRowClick?: (row: T) => void; rowKey: (row: T) => string; pageSize?: number; footer?: ReactNode;
  rowClassName?: (row: T) => string;
}) {
  const [page, setPage] = useState(0);
  const data = useMemo(() => rows ?? [], [rows]);
  const pages = Math.max(1, Math.ceil(data.length / pageSize));
  useEffect(() => setPage(0), [data.length]);
  const visible = data.slice(page * pageSize, page * pageSize + pageSize);
  const align = (a?: string) => (a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left');

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-full text-sm">
          <thead>
            <tr className="border-b border-forest/10 bg-white/30">
              {columns.map((c) => (
                <th
                  key={c.key}
                  className={`whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-forest-400 ${align(c.align)} ${c.hideOnMobile ? 'hidden md:table-cell' : ''} ${c.className ?? ''}`}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {loading ? (
              <tr>
                <td colSpan={columns.length} className="py-12">
                  <Spinner />
                </td>
              </tr>
            ) : error ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-10 text-center text-sm text-red-600">{error}</td>
              </tr>
            ) : visible.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-12 text-center">
                  <Inbox className="mx-auto mb-2 h-8 w-8 text-gray-300" />
                  <div className="text-sm text-gray-500">{empty}</div>
                </td>
              </tr>
            ) : (
              visible.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors ${onRowClick ? 'cursor-pointer hover:bg-gold-50/60' : 'hover:bg-gray-50/60'} ${rowClassName?.(row) ?? ''}`}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={`px-4 py-3 align-middle ${align(c.align)} ${c.hideOnMobile ? 'hidden md:table-cell' : ''} ${c.className ?? ''}`}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
          {footer && !loading && visible.length > 0 && <tfoot className="border-t border-forest/10 bg-white/40 font-semibold text-forest">{footer}</tfoot>}
        </table>
      </div>
      {pages > 1 && (
        <div className="flex items-center justify-between border-t border-gray-100 px-4 py-2.5 text-xs text-gray-500">
          <span>
            {page * pageSize + 1}–{Math.min(data.length, (page + 1) * pageSize)} de {data.length}
          </span>
          <div className="flex items-center gap-1">
            <button className="rounded-md p-1.5 hover:bg-gray-100 disabled:opacity-40" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Anterior">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2">
              {page + 1} / {pages}
            </span>
            <button className="rounded-md p-1.5 hover:bg-gray-100 disabled:opacity-40" disabled={page >= pages - 1} onClick={() => setPage(page + 1)} aria-label="Próxima">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
