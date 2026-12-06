// お知らせを「この端末で見たか」の記録。localStorage に見た id を貯める。
// 重要なお知らせのポップアップ判定と、お知らせボタン（ベル）の新着ドットの
// 判定の両方に使う。お知らせ一覧モーダルを開くと全件が既読になる。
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
  markNewsSeenMany([id]);
}

export function markNewsSeenMany(ids: string[]): void {
  try {
    const seen = loadSeenNewsIds();
    let changed = false;
    for (const id of ids) {
      if (!seen.includes(id)) {
        seen.push(id);
        changed = true;
      }
    }
    if (changed) localStorage.setItem(KEY, JSON.stringify(seen));
  } catch {
    // 保存できなくても致命的ではない（次回またポップアップや新着ドットが出るだけ）
  }
}
