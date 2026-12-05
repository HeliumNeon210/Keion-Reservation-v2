// 端末ごとのテーマ設定。localStorage に保存し、この端末の表示だけに効く
// （他の利用者の画面には影響しない）。色の実体は styles.css の
// CSS 変数（data-theme 属性で切り替え）が持つ。
export interface ThemeDef {
  id: string;
  name: string;
  // スウォッチ表示用の代表色（styles.css の --accent と同じ値）
  accent: string;
}

export const THEMES: ThemeDef[] = [
  { id: "teal", name: "ティール", accent: "#0ea5a5" },
  { id: "blue", name: "ブルー", accent: "#2b7cd3" },
  { id: "pink", name: "ピンク", accent: "#d6336c" },
  { id: "green", name: "グリーン", accent: "#2f9e44" },
  { id: "purple", name: "パープル", accent: "#7048c9" },
];

export const DEFAULT_THEME = "teal";

const KEY = "keion-theme";

export function loadTheme(): string {
  try {
    const v = localStorage.getItem(KEY);
    if (v && THEMES.some((t) => t.id === v)) return v;
  } catch {
    // 読めなければ既定テーマ
  }
  return DEFAULT_THEME;
}

export function applyTheme(id: string): void {
  document.documentElement.dataset.theme = id;
}

export function saveTheme(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // 保存できなくても表示の切り替え自体は続けられる
  }
}

// 起動時に保存済みテーマを反映する（描画前に呼ぶ）
export function initTheme(): void {
  applyTheme(loadTheme());
}
