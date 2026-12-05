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

// 画面が扱うデータ一式
export interface ApiData {
  reservations: Reservation[];
  slotData: SlotData;
  historyAlert: HistoryAlert | null; // 無ければ null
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
