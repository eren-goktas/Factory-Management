/**
 * A person's name in schedules and boards. The signed-in person's own name is highlighted,
 * so a worker finds themself at a glance.
 */
export const OWN_HIGHLIGHT = "rounded bg-yellow-200 px-1 font-semibold text-slate-900 ring-1 ring-yellow-500";

export default function PersonName({ name, me, short }: { name: string; me: boolean; short?: boolean }) {
  const shown = short ? name.split(" ")[0] : name;
  if (!me) return <>{shown}</>;
  return <span className={OWN_HIGHLIGHT} title="You">{shown}{short ? "" : " (you)"}</span>;
}

/** Names separated by commas, with the signed-in person's highlighted. */
export function NameList({ people, meId, short, empty = "—" }: { people: { id: string; name: string }[]; meId?: string | null; short?: boolean; empty?: string }) {
  if (!people.length) return <>{empty}</>;
  return <>{people.map((p, i) => <span key={p.id}>{i > 0 && ", "}<PersonName name={p.name} me={p.id === meId} short={short} /></span>)}</>;
}
