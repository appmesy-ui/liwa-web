/** Texto CSV con punto y coma, que es lo que abre bien Excel en español. */
export const toCsv = (rows: unknown[][]) => rows.map((row) => row.map((value) => {
  const text = String(value ?? "");
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}).join(";")).join("\n");

export function downloadCsv(name: string, rows: unknown[][]) {
  const url = URL.createObjectURL(new Blob(["\ufeff", toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
