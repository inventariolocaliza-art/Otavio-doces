import { fmtDateTime } from './format';

export interface ExportColumn<T> {
  header: string;
  /** valor exibido (texto formatado) */
  value: (row: T) => string | number | null | undefined;
  /** valor numérico bruto para o Excel (opcional) */
  raw?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
}

function safeName(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9-_]+/g, '_').toLowerCase();
}

export async function exportPDF<T>(opts: {
  title: string; subtitle?: string; columns: ExportColumn<T>[]; rows: T[]; totals?: (string | number)[]; landscape?: boolean;
}) {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = autoTableMod.default;
  const doc = new jsPDF({ orientation: opts.landscape || opts.columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();

  // Cabeçalho com identidade visual
  doc.setFillColor(41, 59, 49);
  doc.rect(0, 0, pageW, 64, 'F');
  doc.setTextColor(221, 184, 117);
  doc.setFont('times', 'bold');
  doc.setFontSize(18);
  doc.text('Otávio Augusto Doces', 32, 30);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('OTÁVIO GESTÃO', 32, 46);
  doc.setTextColor(255, 255, 255);
  doc.text(`Gerado em ${fmtDateTime(new Date().toISOString())}`, pageW - 32, 46, { align: 'right' });

  doc.setTextColor(41, 59, 49);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(opts.title, 32, 92);
  if (opts.subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(90, 90, 90);
    doc.text(opts.subtitle, 32, 108);
  }

  autoTable(doc, {
    startY: opts.subtitle ? 120 : 104,
    head: [opts.columns.map((c) => c.header)],
    body: opts.rows.map((r) => opts.columns.map((c) => String(c.value(r) ?? ''))),
    foot: opts.totals ? [opts.totals.map((t) => String(t))] : undefined,
    styles: { fontSize: 8.5, cellPadding: 5 },
    headStyles: { fillColor: [41, 59, 49], textColor: [221, 184, 117] },
    footStyles: { fillColor: [247, 245, 239], textColor: [41, 59, 49], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [250, 249, 245] },
    columnStyles: Object.fromEntries(opts.columns.map((c, i) => [i, { halign: c.align ?? 'left' }])),
    margin: { left: 32, right: 32 },
    didDrawPage: () => {
      const h = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(140, 140, 140);
      doc.text(`Página ${doc.getNumberOfPages()}`, pageW - 32, h - 16, { align: 'right' });
    },
  });
  doc.save(`${safeName(opts.title)}.pdf`);
}

export async function exportExcel<T>(opts: { title: string; columns: ExportColumn<T>[]; rows: T[]; sheet?: string }) {
  const XLSX = await import('xlsx');
  const data = [
    opts.columns.map((c) => c.header),
    ...opts.rows.map((r) => opts.columns.map((c) => {
      const v = c.raw ? c.raw(r) : c.value(r);
      return v ?? '';
    })),
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = opts.columns.map((c) => ({ wch: Math.max(12, c.header.length + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, (opts.sheet ?? 'Relatório').slice(0, 31));
  XLSX.writeFile(wb, `${safeName(opts.title)}.xlsx`);
}
