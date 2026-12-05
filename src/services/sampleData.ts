import type { Reservation } from "../types";

// 表示確認用の仮データ。GAS 接続時に置き換える。
export const SAMPLE_RESERVATIONS: Reservation[] = [
  { id: "s1", date: "2026-12-07", startHour: 16, bandName: "バンドA", memberCount: 5 },
  { id: "s2", date: "2026-12-08", startHour: 17, bandName: "バンドB", memberCount: 4 },
  { id: "s3", date: "2026-12-10", startHour: 16, bandName: "バンドC", memberCount: 6 },
  { id: "s4", date: "2026-12-10", startHour: 17, bandName: "バンドC", memberCount: 6 },
  { id: "s5", date: "2026-12-15", startHour: 16, bandName: "バンドB", memberCount: 4 },
  { id: "s6", date: "2026-12-17", startHour: 16, bandName: "バンドA", memberCount: 5 },
  { id: "s7", date: "2026-12-17", startHour: 17, bandName: "バンドA", memberCount: 5 },
  { id: "s8", date: "2026-12-18", startHour: 17, bandName: "バンドE", memberCount: 3 },
];
