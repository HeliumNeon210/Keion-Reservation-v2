// 重要なお知らせのポップアップを「この端末で確認済みか」の記録。
// localStorage に確認済みの id を貯める。ポップアップは最初に目に入れる
// ためだけのもので、閉じた後もお知らせ欄でいつでも読み返せる。
const KEY = "keion-news-seen";

export function loadSeenNewsIds(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function markNewsSeen(id: string): void {
  try {
    const seen = loadSeenNewsIds();
    if (!seen.includes(id)) seen.push(id);
    localStorage.setItem(KEY, JSON.stringify(seen));
  } catch {
    // 保存できなくても致命的ではない（次回またポップアップが出るだけ）
  }
}
