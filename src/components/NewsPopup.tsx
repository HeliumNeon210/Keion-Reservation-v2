import type { NewsItem } from "../types";
import { NewsRow } from "./NewsSection";

// 重要なお知らせを、サイトを開いたときに最初に目に入れてもらうための
// モーダル。役割はそれだけで、閉じた後もお知らせ欄に固定表示されて
// いつでも読み返せる。
export default function NewsPopup({
  item,
  onConfirm,
}: {
  item: NewsItem;
  onConfirm: () => void;
}) {
  return (
    <div className="stage">
      <div className="modal">
        <h2>重要なお知らせ</h2>
        <div className="msub">サイト管理者からのお知らせです</div>
        <div className="popupnews">
          <NewsRow item={item} />
        </div>
        <button className="submit" onClick={onConfirm}>
          確認しました
        </button>
        <div className="hint">
          閉じた後も、画面上部のお知らせ欄で読み返せます
        </div>
      </div>
    </div>
  );
}
