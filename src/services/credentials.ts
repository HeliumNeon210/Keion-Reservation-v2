// この端末に保存するバンドの証明（バンド名・パスワード・普段の人数）。
// 仕様決定: 端末が証明を覚え、2回目以降は入力なしで使えるようにする。
export interface SavedBand {
  bandName: string;
  password: string;
  memberCount?: number;
}

const KEY = "keion-band";

export function loadSavedBand(): SavedBand | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedBand;
    if (!parsed.bandName || !parsed.password) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveBand(band: SavedBand): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(band));
  } catch {
    // 保存できなくても予約自体は続けられる
  }
}

export function clearSavedBand(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 何もしない
  }
}
