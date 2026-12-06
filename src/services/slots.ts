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

// 表示用アイテム: 同じグループの連続した予約は1つにまとめる（空き枠はまとめない）
export interface DisplayItem {
  startHour: number;
  endHour: number; // 終了時（この時刻は含まない）
  reservation: Reservation | null;
  extra: boolean;
}

export function displayItems(slots: Slot[]): DisplayItem[] {
  const items: DisplayItem[] = [];
  for (const s of slots) {
    const last = items[items.length - 1];
    if (
      last &&
      last.reservation &&
      s.reservation &&
      last.reservation.groupId &&
      last.reservation.groupId === s.reservation.groupId &&
      last.endHour === s.startHour
    ) {
      last.endHour = s.startHour + 1;
      last.extra = last.extra && s.extra;
    } else {
      items.push({
        startHour: s.startHour,
        endHour: s.startHour + 1,
        reservation: s.reservation,
        extra: s.extra,
      });
    }
  }
  return items;
}
