import type { NewsItem } from "../types";

// "2026/12/06 05:12:33" → "12/6"
export function fmtDate(createdAt: string): string {
  const m = createdAt.match(/\d{4}\/(\d{1,2})\/(\d{1,2})/);
  if (m) return `${Number(m[1])}/${Number(m[2])}`;
  return createdAt.slice(0, 10);
}

// お知らせ本文の描画。改行は CSS（white-space: pre-wrap）任せだと
// 実機で空白に潰れてしまうことがあったため、"\n" で分割して
// 行間に <br /> を挟んで描画する。空行は空行として出る。
export function NewsText({ text }: { text: string }) {
  return (
    <div className="newstext">
      {text.split("\n").map((line, i) => (
        <span key={i}>
          {i > 0 && <br />}
          {line}
        </span>
      ))}
    </div>
  );
}

export function NewsRow({ item }: { item: NewsItem }) {
  return (
    <div
      className={
        "newsrow" +
        (item.official ? " official" : "") +
        (item.important ? " important" : "")
      }
    >
      <div className="newshead">
        {item.important && <span className="newsbadge imp">重要</span>}
        {/* 投稿者と日付は小さく薄い文字で並べる（ポップアップ側と形式を揃える）。
            「サイト運営者」バッジは投稿者名で分かるため一覧では付けない。
            公式かどうかは行の背景色（.official）で区別される。 */}
        <span className="newsmeta">
          {item.author} {fmtDate(item.createdAt)}
        </span>
      </div>
      {item.title && <div className="newstitle">{item.title}</div>}
      <NewsText text={item.text} />
    </div>
  );
}
