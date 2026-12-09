"use client";
/** CSV (Excel) indirme ve yazdır/PDF düğmeleri. Yazdırırken menü ve düğmeler gizlenir (globals.css @media print). */
export default function ExportButtons({ csvHref }: { csvHref: string }) {
  return (
    <span className="no-print flex gap-2 text-xs">
      <a href={csvHref} className="rounded border px-2 py-1 hover:bg-slate-100">⬇ Export CSV (Excel)</a>
      <button onClick={() => window.print()} className="rounded border px-2 py-1 hover:bg-slate-100">🖨 Print / PDF</button>
    </span>
  );
}
