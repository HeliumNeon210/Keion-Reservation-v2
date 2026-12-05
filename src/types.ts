export interface Reservation {
  id: string;
  date: string; // YYYY-MM-DD
  startHour: number; // 何時ぴったりで統一（例: 16 は 16:00〜17:00）
  bandName: string;
  memberCount: number;
}

export interface Slot {
  date: string;
  startHour: number;
  extra: boolean; // 臨時枠かどうか
  reservation: Reservation | null;
}
