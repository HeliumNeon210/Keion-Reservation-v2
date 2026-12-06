import type { NewsItem } from "../types";
import { fmtDate, NewsText } from "./NewsSection";

// 重要なお知らせを、サイトを開いたときに最初に目に入れてもらうための
// モーダル。役割はそれだけで、確認した後もお知らせ一覧（ベルボタン）
// からいつでも読み返せる。見出しはタイトルがあればそれを使い、無ければ
// 既定の「重要なお知らせ」。薄い文字の行には投稿者と日付だけを出す。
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
        <h2>{item.title ? item.title : "重要なお知らせ"}</h2>
        <div className="msub">
          {item.author} {fmtDate(item.createdAt)}
        </div>
        <div className="popupnews">
          <NewsText text={item.text} />
        </div>
        <button className="submit" onClick={onConfirm}>
          確認しました
        </button>
        <div className="hint">
          閉じた後も、カレンダー右上のお知らせボタンから読み返せます
        </div>
      </div>
    </div>
  );
}
