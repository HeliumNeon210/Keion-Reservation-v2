// 表示モード（1週間 / カレンダー）の端末ごとの設定。
// 初回（保存がない端末）は1週間表示が既定。切り替えたら
// localStorage に保存し、次回もその表示で開く。
export type ViewMode = "week" | "calendar";

export const DEFAULT_VIEW_MODE: ViewMode = "week";

const KEY = "keion-view-mode";

export function loadViewMode(): ViewMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "week" || v === "calendar") return v;
  } catch {
    // 読めなければ既定（1週間）
  }
  return DEFAULT_VIEW_MODE;
}

export function saveViewMode(mode: ViewMode): void {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // 保存できなくても表示の切り替え自体は続けられる
  }
}
