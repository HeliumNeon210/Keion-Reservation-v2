interface Props {
  onClose: () => void;
}

// 使い方ヘルプ。内容は固定文（サイトの更新と一緒に直す）。
// 重要な変更の告知はお知らせのポップアップが担い、ここは常設の手引き。
export default function HelpModal({ onClose }: Props) {
  return (
    <div className="stage" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>使い方</h2>
        <div className="msub">軽音班 講堂予約のヘルプ</div>

        <div className="sect">予約のしかた</div>
        <ul className="helplist">
          <li>カレンダーで日を押すと、その日の枠が出ます</li>
          <li>空き枠を押して選びます（複数選べます）</li>
          <li>バンド名・パスワード・人数を入れて、予約を確定します</li>
        </ul>

        <div className="sect">表示の切り替え</div>
        <ul className="helplist">
          <li>
            最初は1週間分が表示されます。右上の「カレンダー表示」ボタンを押すと、4週間分のカレンダー表示に切り替わります
          </li>
          <li>切り替えた表示はこの端末に保存され、次回もその表示で開きます</li>
        </ul>

        <div className="sect">初めて使うバンドへ</div>
        <ul className="helplist">
          <li>
            初めてのバンド名とパスワードで予約すると、その時点でバンドが登録されます
          </li>
          <li>以後の予約・削除には、そのパスワードが必要です</li>
          <li>パスワードはバンドのメンバーで共有してください</li>
        </ul>

        <div className="sect">この端末が覚えること</div>
        <ul className="helplist">
          <li>
            一度予約すると、バンド名・パスワード・人数をこの端末が覚えます
          </li>
          <li>次回からは入力が省けます（別の端末では覚えていません）</li>
        </ul>

        <div className="sect">予約の削除</div>
        <ul className="helplist">
          <li>自分のバンドの予約を押すと、削除の手続きが出ます</li>
          <li>
            この端末に記憶があれば確認だけ、無ければパスワードの入力が必要です
          </li>
          <li>
            複数の枠をまとめて予約した場合は、1つずつでも全部まとめてでも消せます
          </li>
        </ul>

        <div className="sect">パスワードを忘れたら</div>
        <ul className="helplist">
          <li>
            管理者に聞いてください（管理者はバンド一覧で確認できます）
          </li>
        </ul>

        <div className="sect">お知らせについて</div>
        <ul className="helplist">
          <li>
            重要なお知らせは、サイトを開いたときに表示されます
          </li>
          <li>
            お知らせは、カレンダー右上のベルボタンからいつでも見返せます
          </li>
          <li>新しいお知らせがあると、ベルボタンに赤い点が付きます</li>
        </ul>
      </div>
    </div>
  );
}
