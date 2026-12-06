export interface Reservation {
  id: string;
  date: string; // YYYY-MM-DD
  startHour: number; // 何時ぴったりで統一（例: 16 は 16:00〜17:00）
  bandName: string;
  memberCount: number;
  groupId: string; // まとめ予約のグループ。単独予約や引き継ぎ分は空文字のことがある
}

export interface Slot {
  date: string;
  startHour: number;
  extra: boolean; // 臨時枠かどうか
  reservation: Reservation | null;
}

// GAS から取得した枠の元データ
export interface SlotData {
  weekly: Map<number, number[]>; // 曜日 (0=日〜6=土) → 開始時刻（時）の配列
  extra: Map<string, number[]>; // 日付 (YYYY-MM-DD) → 開始時刻（時）の配列
  blocked: Map<string, number[]>; // 日付 (YYYY-MM-DD) → 開始時刻（時）の配列
}

// 履歴の記録に失敗したアラート（GAS の doGet の historyAlert）
// 履歴シートに書けなかった事実を GAS 側のスクリプトプロパティに残したもの。
// 表示は管理パネル内だけ（一般ユーザーの画面には出さない）。
export interface HistoryAlert {
  at: string; // 最終失敗の日時（日本時間の文字列）
  action: string; // 記録しようとしていた操作
  actor: string; // その操作の実行者
  error: string; // エラーメッセージの概要
  count: number; // 累計の失敗回数
}

// お知らせ（GAS の news タブの1件分）。doGet では期限切れでないものだけが
// 新しい順で返る。管理パネルの一覧（listNews）は期限切れも含む全件。
export interface NewsItem {
  id: string;
  createdAt: string; // 投稿日時（日本時間の文字列 "yyyy/MM/dd HH:mm:ss"）
  text: string;
  author: string; // 投稿した管理者の名前。公式なら「サイト管理者」
  official: boolean; // サイト管理者名義（サイト管理者パスコードで照合済み）
  important: boolean; // 重要（ポップアップ表示＋お知らせ一覧の先頭に固定）
  expiresAt: string; // 掲載期限 (YYYY-MM-DD)。空文字なら無期限
  title: string; // 任意のタイトル。空文字なら未設定（ポップアップ見出しは既定文言）
}

// 画面が扱うデータ一式
export interface ApiData {
  reservations: Reservation[];
  slotData: SlotData;
  historyAlert: HistoryAlert | null; // 無ければ null
  news: NewsItem[];
}

// 管理パネルのバンド一覧（GAS の admin op: listBands の1件分）
// パスワードを含むのは、忘れたバンドに管理者が教えるため（仕様決定）
export interface BandInfo {
  bandName: string;
  password: string;
  memberCount: number | ""; // 普段の人数。未設定なら空文字
  createdAt: string; // 登録日時（シートの表示値そのまま）
}

// 管理パネルの履歴（GAS の admin op: getHistory の1件分）
export interface HistoryEntry {
  timestamp: string; // シートの表示値そのまま
  action: string;
  actor: string;
  detail: string; // JSON 文字列（GAS の記録そのまま）
}

// 要望・不具合報告の種別（GAS の検証リストと一致させる）
export type FeedbackType = "要望" | "不具合・エラー" | "その他";

// エラー報告に自動で付ける文脈。FeedbackModal から JSON 文字列化して送る。
// パスワードなど送ってはいけない情報はここに入れない。
export interface FeedbackContext {
  operation: string; // 何の操作で出たか（例: 予約 / 削除 / データの読み込み）
  message: string; // エラーメッセージ
  params?: string; // その操作のパラメータ概要（日付・選んでいた時間など）
  at: string; // 発生時刻
  userAgent: string; // ブラウザ情報
}

// 要望・報告の1件分（投稿フォームの送信内容と、管理パネルの一覧で共用）
export interface FeedbackEntry {
  id: string;
  createdAt: string;
  type: string;
  body: string;
  bandName: string;
  context: string; // FeedbackContext の JSON 文字列。手動の要望では空文字
  status: string; // "未対応" | "対応済み"
}
