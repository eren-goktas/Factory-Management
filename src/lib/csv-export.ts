/** CSV dışa aktarma: Excel'in Türkçe/İngilizce karakterleri doğru açması için UTF-8 BOM ve ; ayırıcı kullanılır. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\uFEFF" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
}

export const csvResponse = (name: string, rows: (string | number | null | undefined)[][]) =>
  new Response(toCsv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
