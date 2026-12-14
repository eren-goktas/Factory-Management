import { creditLine, partPhoto } from "@/lib/images";

/** İş emri metnindeki parça adına göre fotoğraf; eşleşme yoksa hiçbir şey çizmez. */
export default function PartPhoto({ text, className }: { text: string | null | undefined; className: string }) {
  const src = partPhoto(text);
  if (!src) return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={text ?? ""} title={creditLine(src)} loading="lazy" className={`rounded border bg-white object-contain ${className}`} />;
}
