import type { ApiData, HistoryAlert, NewsItem, Reservation, SlotData } from "../types";
import type { AdminRole } from "./admin";

// GAS WebアプリのURL（テスト環境）。本番切り替え時はここを差し替える。
export const GAS_URL =
  "https://script.google.com/macros/s/AKfycbxzdvPmoO2j9tbTGtLJC2v6D2V6foIXZkePPQsT6VyP-jJhbQUaasPTsIRqPHd7QE1Y/exec";

interface RawReservation {
  id: string;
  date: string;
  startTime: string; // "16:00"
  bandName: string;
  memberCount: number;
  groupId: string;
}

interface RawData {
  ok: boolean;
  error?: string;
  reservations: RawReservation[];
  weeklySlots: { weekday: number; startTime: string }[];
  extraSlots: { date: string; startTime: string }[];
  blockedSlots: { date: string; startTime: string }[];
  historyAlert?: HistoryAlert | null;
  news?: NewsItem[];
}

// "16:00" → 16
function hourOf(startTime: string): number {
  return Number(String(startTime).split(":")[0]);
}

function toHourMap(list: { date: string; startTime: string }[]): Map<string, number[]> {
  const map = new Map<string, number[]>();
  for (const item of list) {
    const hours = map.get(item.date) ?? [];
    hours.push(hourOf(item.startTime));
    map.set(item.date, hours);
  }
  return map;
}

// 全データを取得する（予約・毎週枠・臨時枠・ブロック）
export async function fetchData(): Promise<ApiData> {
  let res: Response;
  try {
    res = await fetch(GAS_URL);
  } catch {
    throw new Error("通信に失敗しました。接続を確認してください");
  }
  if (!res.ok) throw new Error(`データを取得できませんでした (HTTP ${res.status})`);
  const json = (await res.json()) as RawData;
  if (!json.ok) throw new Error(json.error || "データの取得に失敗しました");

  const reservations: Reservation[] = (json.reservations ?? []).map((r) => ({
    id: String(r.id),
    date: r.date,
    startHour: hourOf(r.startTime),
    bandName: r.bandName,
    memberCount: Number(r.memberCount) || 0,
    groupId: r.groupId ? String(r.groupId) : "",
  }));

  const weekly = new Map<number, number[]>();
  for (const s of json.weeklySlots ?? []) {
    const hours = weekly.get(s.weekday) ?? [];
    hours.push(hourOf(s.startTime));
    weekly.set(s.weekday, hours);
  }
  const slotData: SlotData = {
    weekly,
    extra: toHourMap(json.extraSlots ?? []),
    blocked: toHourMap(json.blockedSlots ?? []),
  };
  const news: NewsItem[] = (json.news ?? []).map((n) => ({
    id: String(n.id),
    createdAt: String(n.createdAt ?? ""),
    text: String(n.text ?? ""),
    author: String(n.author ?? ""),
    official: n.official === true,
    important: n.important === true,
    expiresAt: String(n.expiresAt ?? ""),
    title: String(n.title ?? ""),
  }));
  return { reservations, slotData, historyAlert: json.historyAlert ?? null, news };
}

// POST の共通処理。GAS の都合で Content-Type は text/plain にし、
// プリフライトを避ける（GAS 側は本文を JSON として読む）。
async function postAction<T>(body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("通信に失敗しました。接続を確認してください");
  }
  if (!res.ok) throw new Error(`送信に失敗しました (HTTP ${res.status})`);
  const json = (await res.json()) as { ok: boolean; error?: string; result: T };
  if (!json.ok) throw new Error(json.error || "処理に失敗しました");
  return json.result;
}

// 複数枠の一括予約。未登録のバンド名なら、そのパスワードで登録になる。
export function addReservations(params: {
  bandName: string;
  password: string;
  date: string; // YYYY-MM-DD
  startHours: number[];
  memberCount: number;
}): Promise<{ groupId: string; created: { id: string; startTime: string }[] }> {
  return postAction({ action: "addReservations", ...params });
}

// 予約の削除。自分のバンド分は bandName + password、
// 管理者は adminPasscode + adminName で消せる。
export function deleteReservations(params: {
  ids: string[];
  bandName?: string;
  password?: string;
  adminPasscode?: string;
  adminName?: string;
}): Promise<{ deleted: string[] }> {
  return postAction({ action: "deleteReservations", ...params });
}

// 要望・不具合報告の投稿。認証なしで誰でも送れる（GAS 側で種別と
// 内容を検証する）。context はエラー報告の文脈を JSON 文字列化したもの。
export function submitFeedback(params: {
  type: string;
  body: string;
  bandName?: string;
  context?: string;
}): Promise<{ id: string }> {
  return postAction({ action: "submitFeedback", ...params });
}

// 管理者操作。op は GAS 側 admin_ の分岐名で、Code.gs の定義に合わせる:
//   addWeeklyRange    { weekday, startHour, endHour }
//   removeWeekly      { weekday, startTime }
//   addExtraRange     { date, startHour, endHour }
//   removeExtra       { date, startTime }
//   addBlockedRange   { date, startHour, endHour }
//   removeBlocked     { date, startTime }
//   resetBandPassword { bandName, newPassword }
//   deleteBand        { bandName }
//   changePasscode    { newPasscode }
//   listBands         → { op, bands: BandInfo[] }
//   getHistory        → { op, history: HistoryEntry[] }
//   clearHistoryAlert 履歴の記録失敗アラートを消す
//   restoreReservations { items: [{date, startTime, bandName, memberCount?, groupId?}] }
//                     → { op, restoredIds: string[] }
//   addNews           { text, official, important, expiresAt, siteAdminPasscode }
//   deleteNews        { id, siteAdminPasscode }
//   listNews          → { op, news: NewsItem[] }
//   listFeedback      → { op, feedback: FeedbackEntry[] }
//   setFeedbackStatus { id, status }
//   deleteFeedback    { id }
//   verifyLogin       → { op, role } ログイン照合（下記の verifyAdminLogin）
// 範囲指定は GAS 側で1時間単位の枠に分割される。
export function adminAction<T = { op: string }>(
  op: string,
  params: Record<string, unknown>,
  admin: { adminPasscode: string; adminName: string }
): Promise<T> {
  return postAction<T>({
    action: "admin",
    op,
    adminPasscode: admin.adminPasscode,
    adminName: admin.adminName,
    ...params,
  });
}

// 管理者ログインの照合。入力したパスコードが管理者用かサイト管理者用かを
// GAS 側で照合し、役割（role）を返す。どちらにも一致しなければ
// GAS 側がエラーを返すので、間違ったパスコードでは入室できない。
// 失敗が続くと GAS 側の総当たり対策で応答が遅延することがある。
export function verifyAdminLogin(params: {
  passcode: string;
  name: string;
}): Promise<{ op: string; role: AdminRole }> {
  return adminAction<{ op: string; role: AdminRole }>(
    "verifyLogin",
    {},
    { adminPasscode: params.passcode, adminName: params.name }
  );
}
