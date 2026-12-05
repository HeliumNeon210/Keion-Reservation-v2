import type { Reservation, Slot } from "../types";

// 毎週枠（元の依頼文の基本時間）: 月=1, 火=2, 木=4, 金=5
const WEEKLY: Record<number, number[]> = {
  1: [16, 17],
  2: [16, 17],
  4: [16, 17],
  5: [17],
};

// 臨時枠とブロックは、後で GAS から取得する。今は空。
const EXTRA: Record<string, number[]> = {};
const BLOCKED: Record<string, number[]> = {};

export function toKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

// その日の枠 = 毎週枠 − ブロック ＋ 臨時枠（現行ルールを引き継ぐ）
export function slotsForDate(date: Date, reservations: Reservation[]): Slot[] {
  const key = toKey(date);
  const weekly = WEEKLY[date.getDay()] ?? [];
  const blocked = new Set(BLOCKED[key] ?? []);
  const hours = new Map<number, boolean>();
  for (const h of weekly) {
    if (!blocked.has(h)) hours.set(h, false);
  }
  for (const h of EXTRA[key] ?? []) {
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
