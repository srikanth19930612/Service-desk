// Writing CSV safely: quoting, and neutralising cells a spreadsheet would run as formulas.
export const csvCell = (v: unknown) => {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  // A semicolon too: where a spreadsheet splits on it, the piece after one could start a formula.
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");
