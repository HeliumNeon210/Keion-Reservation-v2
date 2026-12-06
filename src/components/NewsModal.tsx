import type { NewsItem } from "../types";
import { NewsRow } from "./NewsSection";

// お知らせ一覧モーダル。カレンダー右上のベルボタンから開く。
// 全件表示で、新しい順（GAS が新しい順で返す）。重要なお知らせは
// 先頭に固定する。開いた時点で全件が既読になる（App 側で処理）。
export default function NewsModal({
  news,
  onClose,
}: {
  news: NewsItem[];
  onClose: () => void;
}) {
  const sorted = [
    ...news.filter((n) => n.important),
    ...news.filter((n) => !n.important),
  ];
  return (
    <div className="stage" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>お知らせ</h2>
        {sorted.length === 0 ? (
          <p className="newsempty">お知らせはありません</p>
        ) : (
          <div className="newslist">
            {sorted.map((n) => (
              <NewsRow key={n.id} item={n} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
