import type { Reservation, Slot, SlotData } from "../types";

export function toKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// その日の枠 = 毎週枠 − ブロック ＋ 臨時枠（現行ルールを引き継ぐ）
export function slotsForDate(
  date: Date,
  reservations: Reservation[],
  slotData: SlotData
): Slot[] {
  const key = toKey(date);
  const weekly = slotData.weekly.get(date.getDay()) ?? [];
  const blocked = new Set(slotData.blocked.get(key) ?? []);
  const hours = new Map<number, boolean>();
  for (const h of weekly) {
    if (!blocked.has(h)) hours.set(h, false);
  }
  for (const h of slotData.extra.get(key) ?? []) {
    hours.set(h, true);
  }
  return [...hours.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([startHour, extra]) => ({
      date: key,
      startHour,
      extra,
      reservation:
        reservations.find((r) => r.date === key && r.startHour === startHour) ??
        null,
    }));
}
