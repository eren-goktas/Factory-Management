/** Son onaylı plana göre değişiklik işaretleri (✚ Yeni, ✎ Değişti, ✖ Kaldırıldı). */

export type ChangeKind = "NEW" | "MODIFIED" | "REMOVED" | "UNCHANGED";

export interface ChangeTrackable {
  machineId: string;
  startTime: Date | string;
  endTime: Date | string;
  isRemoved?: boolean;
  lastApprovedStartTime?: Date | string | null;
  lastApprovedEndTime?: Date | string | null;
  lastApprovedMachineId?: string | null;
}

const ms = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : null);

/** Atamanın son onaylı plandan farkına göre isNew/isModified bayraklarını hesaplar. */
export function computeFlags(a: ChangeTrackable) {
  const hasBaseline = a.lastApprovedStartTime != null && a.lastApprovedMachineId != null;
  if (!hasBaseline) return { isNew: true, isModified: false };
  const modified =
    a.lastApprovedMachineId !== a.machineId ||
    ms(a.lastApprovedStartTime) !== ms(a.startTime) ||
    ms(a.lastApprovedEndTime) !== ms(a.endTime);
  return { isNew: false, isModified: modified };
}

export function changeKind(a: ChangeTrackable & { isNew?: boolean; isModified?: boolean }): ChangeKind {
  if (a.isRemoved) return "REMOVED";
  const f = computeFlags(a);
  if (f.isNew) return "NEW";
  if (f.isModified) return "MODIFIED";
  return "UNCHANGED";
}

export const CHANGE_META: Record<ChangeKind, { icon: string; label: string }> = {
  NEW: { icon: "✚", label: "Yeni" },
  MODIFIED: { icon: "✎", label: "Değişti" },
  REMOVED: { icon: "✖", label: "Kaldırıldı" },
  UNCHANGED: { icon: "", label: "Değişmedi" },
};
