/** Open branded HTML in a print window — "Save as PDF" in the dialog
 *  produces the file. Throws on pop-up block. */
export function openPrintWindow(html: string): void {
  const win = window.open('', '_blank', 'width=820,height=900');
  if (!win) throw new Error('Pop-up blocked — allow pop-ups for this site to open the PDF.');
  win.document.write(html);
  win.document.close();
  win.focus();
  win.print();
}

/** Open a table report (orders, customer summary, expenses) as a printable
 *  PDF. Call `reserve()` synchronously in the click handler, BEFORE awaiting
 *  the data — browsers block windows opened after an await. */
export function reservePrintWindow(): Window {
  const win = window.open('', '_blank', 'width=1000,height=900');
  if (!win) throw new Error('Pop-up blocked — allow pop-ups for this site to open the PDF.');
  win.document.write(
    '<p style="font-family:sans-serif;padding:32px;color:#6E6A63">Preparing PDF…</p>',
  );
  return win;
}

export function fillPrintWindow(win: Window, html: string): void {
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  win.print();
}
