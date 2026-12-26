/**
 * Table reports (orders export, customer summary, expense book) — the API
 * returns the table as data and this renders the branded HTML that web
 * (print → Save as PDF) and mobile (expo-print → PDF → share) turn into a PDF.
 */
import { formatBusinessDate, todayBusinessDate } from './dates';

export interface TableReportDTO {
  title: string;
  /** e.g. "20 Nov 2026 – 26 Nov 2026" or "All time". */
  periodLabel: string;
  /** File name WITHOUT extension. */
  filename: string;
  /** Headline figures shown as cards above the table. */
  summary: { label: string; value: string }[];
  columns: { label: string; numeric?: boolean }[];
  rows: (string | number)[][];
  /** Optional bold closing row (same width as `columns`). */
  totalRow?: (string | number)[];
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const num = (n: number): string => n.toLocaleString('en-IN');

export function buildTableReportHtml(report: TableReportDTO): string {
  // Many columns need the wide side of the page.
  const landscape = report.columns.length > 7;
  const cell = (value: string | number, idx: number, tag: 'td' | 'th' = 'td'): string => {
    const numeric = report.columns[idx]?.numeric;
    const text = typeof value === 'number' ? num(value) : esc(value);
    return `<${tag}${numeric ? ' class="num"' : ''}>${text}</${tag}>`;
  };

  const head = report.columns
    .map((c) => `<th${c.numeric ? ' class="num"' : ''}>${esc(c.label)}</th>`)
    .join('');
  const body =
    report.rows.length > 0
      ? report.rows.map((r) => `<tr>${r.map((v, i) => cell(v, i)).join('')}</tr>`).join('')
      : `<tr><td colspan="${report.columns.length}" class="empty">No entries for this period.</td></tr>`;
  const total = report.totalRow
    ? `<tr class="totalrow">${report.totalRow.map((v, i) => cell(v, i)).join('')}</tr>`
    : '';
  const cards = report.summary
    .map(
      (s) =>
        `<div class="card"><div class="label">${esc(s.label)}</div><div class="value">${esc(s.value)}</div></div>`,
    )
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(report.filename)}</title>
<style>
  @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 10mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; color: #2B2D2F;
         background: #fff; padding: 24px; font-size: ${landscape ? 11 : 12.5}px; line-height: 1.45; }
  .wrap { max-width: ${landscape ? 1040 : 720}px; margin: 0 auto; }
  .head { display: flex; justify-content: space-between; align-items: flex-start;
          border-bottom: 3px solid #1B4332; padding-bottom: 14px; }
  .brand { font-size: 24px; font-weight: 800; letter-spacing: 3px; color: #1B4332; }
  .brand small { display: block; letter-spacing: 0.4px; font-weight: 600; font-size: 11px; color: #F77F00; }
  .meta { text-align: right; font-size: 11px; color: #6E6A63; }
  .meta strong { display: block; font-size: 13px; color: #2B2D2F; }
  .cards { display: flex; gap: 8px; margin: 16px 0 18px; flex-wrap: wrap; }
  .card { flex: 1; min-width: 110px; border: 1px solid #EFE7DB; border-radius: 10px; padding: 10px 12px; }
  .card .label { font-size: 9.5px; font-weight: 700; text-transform: uppercase;
                 letter-spacing: 0.8px; color: #6E6A63; }
  .card .value { font-size: 17px; font-weight: 800; color: #1B4332; margin-top: 2px;
                 font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th { text-align: left; font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.6px;
       color: #6E6A63; border-bottom: 1.5px solid #EFE7DB; padding: 6px 6px; }
  td { padding: 5px 6px; border-bottom: 1px solid #F6F0E6; text-transform: none; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  td.num { font-weight: 600; }
  td.empty { text-align: center; color: #6E6A63; padding: 18px; }
  .totalrow td { font-weight: 800; border-top: 2px solid #1B4332; border-bottom: none; }
  .footer { margin-top: 22px; text-align: center; font-size: 10.5px; color: #6E6A63; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="brand">TIFFINO<small>Tiffin &amp; Cloud Kitchen</small></div>
    <div class="meta"><strong>${esc(report.title)}</strong>Period: ${esc(report.periodLabel)}<br/>Generated ${formatBusinessDate(todayBusinessDate())}</div>
  </div>
  ${cards ? `<div class="cards">${cards}</div>` : '<div style="height:16px"></div>'}
  <table>
    <thead><tr>${head}</tr></thead>
    <tbody>${body}${total}</tbody>
  </table>
  <div class="footer">TIFFINO · ${report.rows.length} row${report.rows.length === 1 ? '' : 's'}</div>
</div>
</body>
</html>`;
}
